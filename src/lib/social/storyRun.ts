import 'server-only'
import { put } from '@vercel/blob'
import { and, like, lt } from 'drizzle-orm'
import { db } from '@/lib/db'
import { settings } from '@/lib/db/schema'
import { getSetting, getSocialMode, setSetting } from '@/lib/settings'
import { checkStoryPicture } from '@/lib/ai/storyCheck'
import { instagramPublishingUsage, type VideoSendResult } from '@/lib/newsroom/meta'
import { parseQualityLog, QUALITY_LOG_KEY, VIDEO_PUBLISH_KEY } from '@/lib/video/qualityPure'
import { CLIP_QUEUE_KEY, parseQueue } from '@/lib/ians/clipQueue'
import { loadChannelConfig, secretsOf } from './channels'
import { scrub } from './log'
import { istDay } from './policy'
import { breakingStoryCard, coverStoryCard, packageStoryCard } from './storyCard'
import { finishInstagramStory, lookAtPost, sendFacebookStory, sendInstagramStory, type StoryMedia } from './storyMeta'
import {
  isSitePackage,
  igStoryRoom, itemIssue, mergeStoryItem, needsCaption, openSlot, parseStoryItem, parseStoryLog, planStory, putStoryEntry, storiesOn, storyForm, storyKindOf, storyScore,
  STORY_ITEM_PREFIX, STORY_LOG_KEY, STORY_NETS, type StoryEntry, type StoryFacts, type StoryItem, type StoryNet,
} from './stories'

const ITEM_DAYS = 3

/** Remembers a post that went out and may become a story. Never throws: a story is never worth a failed post. */
export async function noteStoryItem(item: StoryItem): Promise<string> {
  try {
    if (!storiesOn(process.env.SOCIAL_STORIES)) return 'stories are off'
    const key = STORY_ITEM_PREFIX + item.id.slice(0, 120)
    await setSetting(key, JSON.stringify(mergeStoryItem(parseStoryItem(await getSetting(key)), { ...item, title: item.title.replace(/#\S+/g, '').replace(/\s+/g, ' ').trim().slice(0, 300) })))
    return 'noted for the stories'
  } catch (e) {
    console.warn('Story item not saved:', e instanceof Error ? e.message : e)
    return 'not saved'
  }
}

export interface PostedVideo {
  /** The Reel's slug, or `newsroom-<article id>` for a 3D package; also the id of its quality check. */
  id: string
  kind: ReturnType<typeof storyKindOf>
  title: string
  caption: string
  video: string
  seconds?: number
  cover?: string
  /** What the YouTube graphic-visuals filter said; a video it kept off YouTube is no story either. */
  graphic?: string
  posts: Partial<Record<StoryNet, { ok: boolean; ref?: string } | undefined>>
}

/** A posted Reel or package, if it is of a kind that can be a story. */
export async function noteStoryVideo(v: PostedVideo): Promise<string> {
  const posts = Object.fromEntries(STORY_NETS.flatMap((n) => (v.posts[n]?.ok && v.posts[n]?.ref ? [[n, v.posts[n]!.ref!]] : [])))
  if (!v.kind) return 'this kind of video is not used for stories'
  if (!Object.keys(posts).length) return 'not on Instagram or Facebook'
  if (v.graphic === 'skip') return 'graphic visuals: no story'
  if (needsCaption(v.caption)) return 'its caption carries a credit or an AI note, which a story cannot'
  return noteStoryItem({ id: v.id, kind: v.kind, title: v.title, at: new Date().toISOString(), video: v.video, seconds: v.seconds, cover: v.cover, urgent: v.id.startsWith('ians-brk-') || undefined, posts })
}

async function loadItems(now: Date): Promise<StoryItem[]> {
  const mine = like(settings.key, `${STORY_ITEM_PREFIX}%`)
  await db.delete(settings).where(and(mine, lt(settings.updatedAt, new Date(now.getTime() - ITEM_DAYS * 86_400_000)))).catch(() => undefined)
  const rows = await db.select({ value: settings.value }).from(settings).where(mine)
  return rows.map((r) => parseStoryItem(r.value)).filter((i): i is StoryItem => !!i)
}

/** The picture of an item that does not go out as its video: drawn, looked at, stored. */
async function makePicture(item: StoryItem, now: Date): Promise<{ url: string } | { refused: string } | { error: string }> {
  try {
    let jpg: Buffer
    if (item.kind === 'breaking') jpg = await breakingStoryCard({ line: item.title, desk: item.desk, at: new Date(item.at) })
    else if (!isSitePackage(item.id)) jpg = await packageStoryCard({ title: item.title })
    else {
      const res = await fetch(item.cover!, { signal: AbortSignal.timeout(20_000) })
      if (!res.ok) return { error: `cover not fetched (${res.status})` }
      jpg = await coverStoryCard(Buffer.from(await res.arrayBuffer()))
    }
    const verdict = await checkStoryPicture(jpg, item.title)
    if (!verdict) return { error: 'the picture could not be checked' }
    if (!verdict.pass) return { refused: verdict.why || 'the picture desk said no' }
    const blob = await put(`stories/${istDay(now)}/${item.id.replace(/[^a-z0-9-]/gi, '-').slice(0, 80)}.jpg`, jpg, { access: 'public', addRandomSuffix: true, contentType: 'image/jpeg', cacheControlMaxAge: 30 * 24 * 3600 })
    return { url: blob.url }
  } catch (e) {
    return { error: (e instanceof Error ? e.message : String(e)).slice(0, 200) }
  }
}

/** Posts looked up at Meta before a choice, and pictures tried, per handle and run. */
const LOOKS = 8
const PICTURES = 3

/**
 * One call of the timer (/api/cron/stories): the story of the open time of day on each handle. A story is written down as "sending"
 * before it is sent, so a run that dies half way never sends it twice. Never throws. `dry`: says what would go out, sends and saves nothing.
 */
export async function runStories(opts: { now?: Date; dry?: boolean } = {}): Promise<{ slot: string | null; lines: string[] }> {
  const now = opts.now ?? new Date()
  const slot = openSlot(now)
  const stop = (why: string) => ({ slot, lines: [why] })
  if (!slot) return stop('no story time now')
  if (!storiesOn(process.env.SOCIAL_STORIES)) return stop('stories are off (SOCIAL_STORIES)')
  const mode = await getSocialMode()
  const dry = opts.dry || mode === 'dry'
  if (mode === 'off') return stop('social posting is off')
  if ((await getSetting(VIDEO_PUBLISH_KEY)) === 'off') return stop('videos are stopped in Admin > IANS Video')

  const cfg = loadChannelConfig(process.env)
  const secrets = secretsOf(cfg)
  const deps = { fetch: (u: string, i?: RequestInit) => fetch(u, i), waitMs: 150_000 }
  let log = parseStoryLog(await getSetting(STORY_LOG_KEY))
  const items = await loadItems(now)
  const facts: Record<string, StoryFacts> = {}
  for (const q of parseQualityLog(await getSetting(QUALITY_LOG_KEY).catch(() => null))) if (q.pass && q.desks.final && !facts[q.id]) facts[q.id] = { quality: q.desks.final.score }

  for (const c of parseQueue(await getSetting(CLIP_QUEUE_KEY).catch(() => null))) if (c.statement) facts[c.slug] = { ...facts[c.slug], value: c.statement.newsValue }

  let saving: Promise<void> = Promise.resolve()
  /** Both handles write into the one log, one after the other. */
  const record = (e: StoryEntry): Promise<void> => {
    log = putStoryEntry(log, e)
    if (dry) return Promise.resolve()
    const text = JSON.stringify(log)
    saving = saving.catch(() => undefined).then(() => setSetting(STORY_LOG_KEY, text))
    return saving
  }
  const pictures = new Map<string, ReturnType<typeof makePicture>>()
  const outcome = (r: VideoSendResult): Partial<StoryEntry> =>
    r.pending ? { status: 'pending', container: r.pending } : r.ok ? { status: 'sent', ref: r.ref, container: undefined } : { status: 'failed', note: scrub(r.error ?? 'unknown', secrets).slice(0, 240), container: undefined }

  const handle = async (net: StoryNet): Promise<string> => {
    if (!cfg[net]) return `${net}: not set up`
    if (net === 'instagram' && !dry) {
      for (const e of log.filter((x) => x.net === net && x.status === 'pending' && x.container && now.getTime() - Date.parse(x.at) < 20 * 3_600_000)) {
        await record({ ...e, ...outcome(await finishInstagramStory(cfg, e.container!, { ...deps, waitMs: 20_000 })) })
      }
    }
    const first = planStory(items, log, net, slot, now, facts)
    if (!first.picks.length) return `${net}: ${first.reason}`
    if (net === 'instagram') {
      const usage = await instagramPublishingUsage(cfg, deps)
      if (!igStoryRoom(usage)) return `instagram: ${usage === null ? 'its 24-hour count is not known' : `${usage} posts in 24 hours`}, no story so Reels keep their room`
    }
    // Is each post still up, and how is it liked? A post that was taken down never comes back as a story.
    await Promise.all(first.picks.slice(0, LOOKS).map(async ({ item, score }) => {
      const look = await lookAtPost(cfg, net, item.posts[net]!, deps)
      if (look.gone) await record({ at: now.toISOString(), slot, net, id: item.id, kind: item.kind, title: item.title, as: storyForm(item)!, status: 'gone', score, note: 'the post was taken down' })
      if (look.likes !== undefined || look.comments !== undefined) facts[item.id] = { ...facts[item.id], likes: look.likes, comments: look.comments }
    }))
    const plan = planStory(items, log, net, slot, now, facts)
    if (!plan.picks.length) return `${net}: ${plan.reason}`
    if (dry) return `${net}: would send ${plan.picks.slice(0, 3).map((p) => `"${p.item.title}" (${p.item.kind}, ${storyForm(p.item)}, ${p.score})`).join(', then ')}`
    const notes: string[] = []
    for (const { item, score } of plan.picks) {
      const as = storyForm(item)!
      const entry: StoryEntry = { at: new Date().toISOString(), slot, net, id: item.id, kind: item.kind, title: item.title, as, status: 'sending', score }
      let media: StoryMedia
      if (as === 'video') media = { kind: 'video', url: item.video! }
      else {
        if (notes.length >= PICTURES) break
        if (!pictures.has(item.id)) pictures.set(item.id, makePicture(item, now))
        const pic = await pictures.get(item.id)!
        if (!('url' in pic)) {
          const why = 'refused' in pic ? pic.refused : pic.error
          if ('refused' in pic) await record({ ...entry, status: 'refused', note: why })
          notes.push(`"${item.title.slice(0, 60)}" not used: ${why}`)
          continue
        }
        media = { kind: 'picture', url: pic.url }
      }
      await record(entry)
      const r = net === 'instagram' ? await sendInstagramStory(cfg, media, deps) : await sendFacebookStory(cfg, media, deps)
      const done = { ...entry, ...outcome(r) }
      await record(done)
      return `${net}: ${done.status} "${item.title.slice(0, 80)}" (${item.kind}, ${as}, ${score})${done.note ? `: ${done.note}` : ''}${notes.length ? `; ${notes.join('; ')}` : ''}`
    }
    return `${net}: nothing sent; ${notes.join('; ')}`
  }

  const lines = await Promise.all(STORY_NETS.map((n) => handle(n).catch((e) => `${n}: ${scrub(e instanceof Error ? e.message : String(e), secrets).slice(0, 200)}`)))
  await saving.catch(() => undefined)
  return { slot, lines }
}

/** For Admin > IANS Video: the last stories, and how many posts wait for the next time. */
export async function storyOverview(now = new Date()): Promise<{ log: StoryEntry[]; waiting: { title: string; net: StoryNet; score: number }[] }> {
  const log = parseStoryLog(await getSetting(STORY_LOG_KEY).catch(() => null))
  const rows = await db.select({ value: settings.value }).from(settings).where(like(settings.key, `${STORY_ITEM_PREFIX}%`)).catch(() => [])
  const items = rows.map((r) => parseStoryItem(r.value)).filter((i): i is StoryItem => !!i)
  const used = new Set(log.filter((e) => e.status !== 'failed').map((e) => `${e.net} ${e.id}`))
  const waiting = STORY_NETS.flatMap((net) => items.filter((i) => !itemIssue(i, net, now) && !used.has(`${net} ${i.id}`)).map((i) => ({ title: i.title, net, score: storyScore(i, now) })))
  return { log, waiting: waiting.sort((a, b) => b.score - a.score) }
}
