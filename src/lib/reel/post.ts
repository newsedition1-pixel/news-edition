import 'server-only'
import { generateClientTokenFromReadWriteToken } from '@vercel/blob/client'
import { getSetting, getSocialMode, setSetting } from '@/lib/settings'
import { loadChannelConfig, sendXVideo } from '@/lib/social/channels'
import { igCaption } from '@/lib/social/igPlan'
import { originalPlanSkip } from '@/lib/social/xoriginal'
import { checkInstagramContainer, finishInstagramReel, instagramPublishingUsage, sendFacebookReel, startInstagramReel, type VideoSendResult } from '@/lib/newsroom/meta'
import { alreadyPosted, cleanCaption, igHasRoom, isOwnReelBlob, isOwnReelCover, isReelBlobPath, parsePostState, REEL_POST_PREFIX, xReelText, type ReelPostState, type ReelPostTarget } from './postPure'
import { reelKey } from './youtubeQueue'
import { fbReserve } from '@/lib/social/fbBudget'
import { addIansEntry, IANS_LOG_KEY, parseIansLog } from './iansLog'
import { noteStoryVideo } from '@/lib/social/storyRun'
import { storyKindOf } from '@/lib/social/stories'

/** A one-hour token that lets reel-post.yml put one Reel MP4 (reels/YYYY-MM-DD/<slug>.mp4) in the site's Blob store. */
export async function reelUploadToken(pathname: string): Promise<string | null> {
  const token = process.env.BLOB_READ_WRITE_TOKEN
  if (!token || !isReelBlobPath(pathname)) return null
  return generateClientTokenFromReadWriteToken({
    token,
    pathname,
    allowedContentTypes: pathname.endsWith('.jpg') ? ['image/jpeg'] : ['video/mp4'],
    maximumSizeInBytes: pathname.endsWith('.jpg') ? 8 * 1024 * 1024 : 100 * 1024 * 1024,
    validUntil: Date.now() + 60 * 60 * 1000,
    addRandomSuffix: false,
    allowOverwrite: true,
  })
}

const postKey = (slug: string) => REEL_POST_PREFIX + reelKey(slug).slice('reelYt:'.length)

/** True when this Reel already went out on Instagram, Facebook or X (Haryana packages ask before they make one). */
export async function reelDone(slug: string): Promise<boolean> {
  const state = parsePostState(await getSetting(postKey(slug)))
  return alreadyPosted(state, 'instagram-reel') || alreadyPosted(state, 'facebook-reel') || alreadyPosted(state, 'x-reel')
}

export interface ReelPublishInput {
  slug: string
  target: ReelPostTarget
  url?: string
  container?: string
  caption?: string
  /** The Reel's cover picture (reels/YYYY-MM-DD/<slug>-cover.jpg): Instagram's cover and the Facebook thumbnail. */
  cover?: string
  /** For `story`: the length of the file, its headline, and what the YouTube graphic-visuals filter said. */
  seconds?: number
  title?: string
  graphic?: string
  /** Test run: creates the Instagram container and waits for it to be processed, publishes nothing anywhere. */
  test?: boolean
}

type Result = { ok: boolean; ref?: string; error?: string; skipped?: string; pending?: string; thumb?: string }

/** One post of a daily Reel: the Instagram Reel (or the finish of one still processing) or the Facebook Reel. Never throws. */
export async function reelPublish(input: ReelPublishInput): Promise<{ result: Result; state: ReelPostState }> {
  const key = postKey(input.slug)
  const state = parsePostState(await getSetting(key))
  const save = async (name: string, r: Result) => {
    if (input.test) return
    state[name] = { ...r, at: new Date().toISOString() }
    await setSetting(key, JSON.stringify(state))
  }
  const cfg = loadChannelConfig(process.env)
  const deps = { fetch: (u: string, i?: RequestInit) => fetch(u, i) }
  const toResult = (r: VideoSendResult): Result => (r.pending ? { ok: false, pending: r.pending, skipped: 'still processing' } : { ok: r.ok, ref: r.ref, error: r.error, ...(r.thumb ? { thumb: r.thumb } : {}) })
  const caption = cleanCaption(input.caption)
  const coverUrl = input.cover && isOwnReelCover(input.cover) ? input.cover : undefined

  const mode = await getSocialMode()
  if (!input.test && mode !== 'on') return { result: { ok: false, skipped: mode === 'dry' ? 'preview mode: nothing sent' : 'social posting is off' }, state }

  // After the Reel went out (owner 1 Jan 2027, lib/social/stories.ts): it may become one of the day's stories where it was posted.
  if (input.target === 'story') {
    if (input.test || !input.url || !isOwnReelBlob(input.url)) return { result: { ok: false, skipped: input.test ? 'test run: no story' : 'no file' }, state }
    const note = await noteStoryVideo({
      id: input.slug, kind: storyKindOf(input.slug), title: input.title || caption.split('\n')[0], caption, video: input.url, seconds: input.seconds, cover: coverUrl, graphic: input.graphic,
      posts: { instagram: state['instagram-reel'], facebook: state['facebook-reel'] },
    })
    return { result: { ok: true, skipped: note }, state }
  }

  // IANS statement Reels are logged once, so the still statement cards step aside (iansLog.ts). A failure here never stops a post.
  if (!input.test && input.slug.startsWith('ians-') && caption) {
    try {
      // A Haryana package keeps its first lines too, so a later 3D package can tell whether the event was already covered.
      const heads = caption.split('\n').map((l) => l.trim()).filter(Boolean)
      const title = (input.slug.startsWith('ians-pkg-haryana-') ? heads.slice(0, 2).join(' ') : heads[0] ?? '').slice(0, 200)
      const log = parseIansLog(await getSetting(IANS_LOG_KEY))
      const next = addIansEntry(log, { slug: input.slug, title, at: new Date().toISOString() })
      if (next !== log) await setSetting(IANS_LOG_KEY, JSON.stringify(next))
    } catch (e) {
      console.warn('IANS Reel log not written:', e instanceof Error ? e.message : e)
    }
  }

  if (input.target === 'finish') {
    if (!input.container) return { result: { ok: false, error: 'no container' }, state }
    const r = input.test ? toResult(await checkInstagramContainer(cfg, input.container, { ...deps, waitMs: 200_000 })) : toResult(await finishInstagramReel(cfg, input.container, { ...deps, waitMs: 200_000 }))
    await save('instagram-reel', r)
    return { result: r, state }
  }
  if (!input.url || !isOwnReelBlob(input.url)) return { result: { ok: false, skipped: 'no file' }, state }
  if (!caption) return { result: { ok: false, skipped: 'no caption' }, state }

  if (input.target === 'instagram-reel') {
    if (!cfg.instagram) return { result: { ok: false, skipped: 'Instagram is not set up' }, state }
    if (!input.test && alreadyPosted(state, 'instagram-reel')) return { result: { ok: false, skipped: 'already on Instagram' }, state }
    if (!igHasRoom(await instagramPublishingUsage(cfg, deps))) {
      const r = { ok: false, skipped: 'Instagram limit of 50 posts in 24 hours nearly used' }
      await save('instagram-reel', r)
      return { result: r, state }
    }
    const started = await startInstagramReel(cfg, { url: input.url, caption: igCaption(caption, process.env.INSTAGRAM_CTA), cover: coverUrl ? { coverUrl } : undefined }, deps)
    if (!started.ok || !started.ref) {
      const r = toResult(started)
      await save('instagram-reel', r)
      return { result: r, state }
    }
    const r = input.test ? toResult(await checkInstagramContainer(cfg, started.ref, { ...deps, waitMs: 200_000 })) : toResult(await finishInstagramReel(cfg, started.ref, { ...deps, waitMs: 200_000 }))
    await save('instagram-reel', r)
    return { result: r, state }
  }

  if (input.target === 'x-reel') {
    // An IANS clip's Reel as an X video post (30 Dec 2026). Words from the caption, no link; X charges about $0.015 a post.
    if (!cfg.x) return { result: { ok: false, skipped: 'X is not set up' }, state }
    if (input.test) return { result: { ok: true, skipped: 'test run: X not posted' }, state }
    if (alreadyPosted(state, 'x-reel')) return { result: { ok: false, skipped: 'already on X' }, state }
    // Agency clips go to X (owner 31 Dec 2026) unless X_ORIGINAL_KEEP leaves out `ians` (lib/social/xoriginal.ts).
    const planSkip = originalPlanSkip('ians', process.env)
    if (planSkip) return { result: { ok: false, skipped: planSkip }, state }
    const text = xReelText(caption)
    if (!text) return { result: { ok: false, skipped: 'no words for X' }, state }
    const x = await sendXVideo(cfg.x, { text, videoUrl: input.url }, deps)
    const r: Result = x.ok ? { ok: true, ref: x.ref } : { ok: false, error: x.error }
    await save('x-reel', r)
    return { result: r, state }
  }

  // facebook-reel
  if (!cfg.facebook) return { result: { ok: false, skipped: 'Facebook is not set up' }, state }
  if (input.test) return { result: { ok: true, skipped: 'test run: Facebook not posted (the Reel API has no unpublished upload)' }, state }
  if (alreadyPosted(state, 'facebook-reel')) return { result: { ok: false, skipped: 'already on Facebook' }, state }
  // Facebook budget (fbBudget.ts): IANS statement Reels (slug ians-…) have their own 3 places a day, ahead of the text-card Reels
  // (2 a day since 30 Dec 2026), within 10 Facebook items a day in all.
  // A breaking IANS Reel (ians-brk-…) skips only the gap between two IANS Reels.
  // An IANS news package (ians-pkg-…) has its own 5 places a day outside the total (1 Jan 2027; Haryana packages too).
  const slot = await fbReserve(input.slug.startsWith('ians-pkg-') ? 'package' : input.slug.startsWith('ians-') ? 'ians' : 'reel', new Date(), { skipIansGap: input.slug.startsWith('ians-brk-') })
  if (!slot.ok) {
    const r = { ok: false, skipped: slot.reason }
    await save('facebook-reel', r)
    return { result: r, state }
  }
  const r = toResult(await sendFacebookReel(cfg, { url: input.url, description: caption, coverUrl }, deps))
  await save('facebook-reel', r)
  return { result: r, state }
}
