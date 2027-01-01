/**
 * Daily stories on Instagram and the Facebook Page (owner 1 Jan 2027: "jo social media pr post hota hai vo stories bhi lag jaya kre",
 * then "Haan, banao" to 3 to 5 of the day's best posts). Stories reach mostly people who already follow, so they keep followers
 * close; new people still come from Reels, and a story never takes a Reel's place in Instagram's 24-hour limit.
 *
 * What can become a story: only something the site has already posted on that same handle and that passed its check there.
 *  - clip: an agency clip's Reel (slug ians-…), as the same vertical video;
 *  - package: a news package's Reel, as the same video; over 60 seconds (the limit of both handles) a picture instead, with
 *    a line that the whole video is on the profile (a 3D package's own cover; an agency package's headline on a plain ground);
 *  - breaking: a breaking flash in Hindi, drawn as a full-height picture. Facebook only, because Instagram gets no flashes.
 * Not used: statement cards and article photos (their photo credit stands in the caption, and a story has no caption), and anything
 * whose caption carries an AI or photo note, for the same reason.
 *
 * When: five times a day (STORY_SLOTS, IST), none at night. At each time the best post of the last hours that this handle has not had
 * as a story goes out. The first three need only be fresh; the fourth and fifth must score STORY_EXTRA_BAR, so a thin day has three
 * (or fewer, when there was nothing) and a full one five. Pure and unit-tested; the work is in storyRun.ts.
 */
import { istDay } from './policy'

export const STORY_KINDS = ['clip', 'package', 'breaking'] as const
export type StoryKind = (typeof STORY_KINDS)[number]
export const STORY_NETS = ['instagram', 'facebook'] as const
export type StoryNet = (typeof STORY_NETS)[number]

export const STORY_ITEM_PREFIX = 'storyItem:'
export const STORY_LOG_KEY = 'storyLog'
const STORY_LOG_MAX = 80

/** One post that may become a story; one settings row each (storyItem:<id>). */
export interface StoryItem {
  id: string
  kind: StoryKind
  title: string
  at: string
  /** The Reel's MP4 and its cover picture in the site's Blob store. */
  video?: string
  seconds?: number
  cover?: string
  /** A breaking flash: its desk label. */
  desk?: string | null
  /** An agency clip from the breaking lane. */
  urgent?: boolean
  /** The reach score a breaking flash had (lib/social/xviral.ts). */
  reach?: number
  /** The post on each handle; only a handle that has the post can have the story. */
  posts: Partial<Record<StoryNet, string>>
}

export type StoryStatus = 'sending' | 'sent' | 'pending' | 'failed' | 'gone' | 'refused'

/** One story, or one try at one. */
export interface StoryEntry {
  at: string
  /** IST day and the time of day it was for, as "2027-01-02 12:30". */
  slot: string
  net: StoryNet
  id: string
  kind: StoryKind
  title: string
  as: 'video' | 'picture'
  status: StoryStatus
  score: number
  ref?: string
  /** Instagram is still working on it. */
  container?: string
  note?: string
}

// ── Times ────────────────────────────────────────────────────────────────────

/**
 * IST hour and minute of each story. The Page's followers are online most from 9 AM to 7 PM (Metricool, Jan 2027); each time also
 * falls after a news package (7:30 AM, 11:30 AM, 2:15 PM, 5:30 PM, 9:30 PM IST), so a fresh one can go out.
 */
export const STORY_SLOTS: [number, number][] = [[9, 0], [12, 30], [15, 30], [18, 30], [22, 0]]
/** A time that was missed (a run failed, nothing was ready) can still be filled for this long. */
export const STORY_SLOT_MINUTES = 60

const IST_MS = 330 * 60_000
const two = (n: number) => String(n).padStart(2, '0')

/** The slot that is open now ("2027-01-02 12:30"), or null. */
export function openSlot(now: Date): string | null {
  const ist = new Date(now.getTime() + IST_MS)
  const mins = ist.getUTCHours() * 60 + ist.getUTCMinutes()
  const hit = STORY_SLOTS.find(([h, m]) => mins >= h * 60 + m && mins < h * 60 + m + STORY_SLOT_MINUTES)
  return hit ? `${istDay(now)} ${two(hit[0])}:${two(hit[1])}` : null
}

// ── What may become a story ─────────────────────────────────────────────────

/** Instagram and Facebook both take a video story of at most 60 seconds; a little less is asked for, so rounding never costs one. */
export const STORY_MAX_SECONDS = 59.5
export const STORY_MIN_SECONDS = 3

/** 'clip' or 'package' for a Reel's slug; null = this kind of Reel is not used for stories (text cards, hand-made ones). */
export function storyKindOf(slug: string): StoryKind | null {
  if (/^ians-pkg-|-package(-|$)/.test(slug)) return 'package'
  return slug.startsWith('ians-') ? 'clip' : null
}

/** The caption says something a story could not: a photo credit, or that AI made a picture or voice. */
export function needsCaption(caption: string): boolean {
  return /(फ़ोटो|फोटो|photo|image|तस्वीर)\s*[:：]|wikimedia|\bCC (BY|0)|AI[- ]generated|AI tools?\b|AI text-to-speech|AI से (बन|तैयार)/iu.test(caption)
}

/** A 3D package made from a website article (`newsroom-<article id>`), not an agency one. */
export const isSitePackage = (id: string) => id.startsWith('newsroom-')

/** As what the post goes out: the video itself when it is short enough, else a picture; null when there is neither. */
export function storyForm(item: StoryItem): 'video' | 'picture' | null {
  if (item.kind === 'breaking') return 'picture'
  if (item.video && item.seconds !== undefined && item.seconds >= STORY_MIN_SECONDS && item.seconds <= STORY_MAX_SECONDS) return 'video'
  // An agency package's picture is drawn from its title; a 3D package's is its own cover.
  return item.kind === 'package' && (item.cover || !isSitePackage(item.id)) ? 'picture' : null
}

/** Hours a post may still become a story. */
const MAX_AGE_H: Record<StoryKind, number> = { clip: 12, package: 14, breaking: 4 }
/** A breaking flash under this reach score is not one of the day's best. */
export const STORY_BREAKING_REACH = 50

export function itemIssue(item: StoryItem, net: StoryNet, now: Date): string | null {
  if (!item.posts[net]) return 'not posted here'
  const age = (now.getTime() - Date.parse(item.at)) / 3_600_000
  if (!(age >= 0 && age <= MAX_AGE_H[item.kind])) return 'too old'
  if (!storyForm(item)) return 'too long for a story, and no cover'
  if (item.kind === 'breaking' && (item.reach ?? 0) < STORY_BREAKING_REACH) return 'not big enough'
  return null
}

// ── The day's best ───────────────────────────────────────────────────────────

const BASE: Record<StoryKind, number> = { package: 40, clip: 36, breaking: 24 }
const UP = /(उत्तर प्रदेश|\bUP\b|यूपी|लखनऊ|वाराणसी|काशी|अयोध्या|प्रयागराज|कानपुर|नोएडा|गाज़ियाबाद|गाजियाबाद|मेरठ|आगरा|गोरखपुर|मथुरा|बरेली|मुरादाबाद|सीतापुर|योगी|अखिलेश|मायावती|केशव मौर्य)/u

export interface StoryFacts {
  /** The final editor's mark of the video check, 7 to 10 (lib/video/qualityPure.ts). */
  quality?: number
  /** News value of an agency clip, 0 to 100 (lib/ians/clipPrompt.ts), when it was rated for the website. */
  value?: number
  /** Likes and comments on the Instagram post. */
  likes?: number
  comments?: number
}

/** How good a story this post is now. Higher is better. */
export function storyScore(item: StoryItem, now: Date, facts: StoryFacts = {}): number {
  const age = Math.max(0, (now.getTime() - Date.parse(item.at)) / 3_600_000)
  let s = BASE[item.kind]
  if (storyForm(item) === 'video') s += 8
  if (facts.quality !== undefined) s += Math.min(18, Math.max(0, (facts.quality - 7) * 6))
  if (facts.value !== undefined) s += Math.min(15, Math.max(-10, (facts.value - 40) / 3))
  if (item.urgent && age <= 3) s += 12
  if (UP.test(item.title)) s += 6
  if (item.kind === 'breaking') s += Math.min(20, Math.max(0, ((item.reach ?? 0) - STORY_BREAKING_REACH) / 2))
  s += Math.min(20, (facts.likes ?? 0) * 2 + (facts.comments ?? 0) * 4)
  return Math.round((s - age * 1.5) * 10) / 10
}

/** Stories a day that only need to be fresh; the ones after them must score STORY_EXTRA_BAR. */
export const STORY_SURE = 3
export const STORY_EXTRA_BAR = 45

const STOP = new Set('में पर से को का की के ने है हैं था थी और क्या किसने क्यों कैसे कहा बोले बोला बड़ा बड़ी बयान लिए बाद साथ एक यह वह इस उस तो भी ही पहले आज अब नहीं हुआ हुई हुए करने किया गया गई जो the and for with says after'.split(' '))
function words(title: string): Set<string> {
  return new Set(title.normalize('NFC').toLowerCase().replace(/#\S+/g, ' ').replace(/[^\p{L}\p{M}\p{N}\s]/gu, ' ').split(/\s+/).filter((w) => w.length > 2 && !STOP.has(w)))
}

/** Two headlines about the same news: half of the shorter one's words stand in the other, at least three (a leader's name alone is two). */
export function sameNews(a: string, b: string): boolean {
  const x = words(a)
  const y = words(b)
  const shared = [...x].filter((w) => y.has(w)).length
  return shared >= 3 && shared / Math.max(1, Math.min(x.size, y.size)) >= 0.5
}

const DONE: StoryStatus[] = ['sent', 'pending', 'sending']
/** Tries at one time of day; after that the next time gets its own. */
export const STORY_TRIES = 3

export interface StoryPlan {
  /** Best first; the run takes the first one that is still up and whose picture passes. */
  picks: { item: StoryItem; score: number }[]
  reason: string
}

/** What goes out on this handle at this time of day, best first; empty with the reason when nothing does. */
export function planStory(items: StoryItem[], log: StoryEntry[], net: StoryNet, slot: string, now: Date, facts: Record<string, StoryFacts> = {}): StoryPlan {
  const mine = log.filter((e) => e.net === net)
  const none = (reason: string): StoryPlan => ({ picks: [], reason })
  if (mine.some((e) => e.slot === slot && DONE.includes(e.status))) return none('this time already has its story')
  if (mine.filter((e) => e.slot === slot && e.status === 'failed').length >= STORY_TRIES) return none(`${STORY_TRIES} tries failed at this time`)
  const today = slot.slice(0, 10)
  const count = mine.filter((e) => e.slot.startsWith(today) && DONE.includes(e.status)).length
  if (count >= STORY_SLOTS.length) return none('the day has all its stories')
  // A post that was a story here, was refused, or is gone from the handle never comes again; nor does other news of the same event.
  const used = new Set(mine.filter((e) => e.status !== 'failed').map((e) => e.id))
  const failed = new Set(mine.filter((e) => e.slot === slot && e.status === 'failed').map((e) => e.id))
  const recent = mine.filter((e) => DONE.includes(e.status) && now.getTime() - Date.parse(e.at) < 36 * 3_600_000)
  const fit = items.filter((i) => !used.has(i.id) && !failed.has(i.id) && !itemIssue(i, net, now) && !recent.some((e) => sameNews(e.title, i.title)))
  if (!fit.length) return none('no new post to use')
  const ranked = fit.map((item) => ({ item, score: storyScore(item, now, facts[item.id]) })).sort((a, b) => b.score - a.score)
  const picks = count < STORY_SURE ? ranked : ranked.filter((p) => p.score >= STORY_EXTRA_BAR)
  return picks.length ? { picks, reason: '' } : none(`nothing scores ${STORY_EXTRA_BAR} for a story after the third (best ${ranked[0].score})`)
}

// ── Instagram's 24-hour limit ────────────────────────────────────────────────

/**
 * Meta does not say whether stories count towards the posts an account may publish by API in 24 hours, so they are taken to count.
 * Statement cards stop at 44 and Reels at 48 (lib/reel/postPure.ts); stories stop at 40, and when Instagram will not say how many
 * there were, no story goes out, so a story never costs a Reel its place.
 */
export const IG_STORY_ROOM = 40
export const igStoryRoom = (usage: number | null): boolean => usage !== null && usage < IG_STORY_ROOM

// ── Storage ──────────────────────────────────────────────────────────────────

export const storiesOn = (raw: string | undefined) => (raw ?? '').trim().toLowerCase() !== 'off'

export function parseStoryItem(raw: string | null | undefined): StoryItem | null {
  if (!raw) return null
  try {
    const v = JSON.parse(raw) as StoryItem
    return v && typeof v.id === 'string' && typeof v.title === 'string' && typeof v.at === 'string' && STORY_KINDS.includes(v.kind) && !!v.posts && typeof v.posts === 'object' ? v : null
  } catch {
    return null
  }
}

export function parseStoryLog(raw: string | null | undefined): StoryEntry[] {
  if (!raw) return []
  try {
    const v = JSON.parse(raw) as unknown
    return Array.isArray(v) ? v.filter((e): e is StoryEntry => !!e && typeof e.at === 'string' && typeof e.slot === 'string' && typeof e.id === 'string' && STORY_NETS.includes(e.net)) : []
  } catch {
    return []
  }
}

/** Puts an entry in the log, in place of the one for the same handle, time and post. Newest first. */
export function putStoryEntry(log: StoryEntry[], e: StoryEntry): StoryEntry[] {
  return [e, ...log.filter((x) => !(x.net === e.net && x.slot === e.slot && x.id === e.id))].slice(0, STORY_LOG_MAX)
}

/** A post with one more handle added; the first time and words stay. */
export function mergeStoryItem(old: StoryItem | null, next: StoryItem): StoryItem {
  if (!old) return next
  return { ...next, ...Object.fromEntries(Object.entries(old).filter(([, v]) => v !== undefined && v !== null)), posts: { ...old.posts, ...next.posts } } as StoryItem
}
