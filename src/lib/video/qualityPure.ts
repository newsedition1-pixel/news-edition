/**
 * The quality gate of every video (owner 1 Jan 2027: "pahle tum check kroge ki accha bna hai … tabhi publish kroge … bekaar and
 * unprofessional bna hai to vo use nhi kroge .. dubara accha banake"). The workflow measures the finished file and sends its
 * frames, sound and script (newsroom/pipeline/quality.mjs); /api/video-check asks for the words and the review; this module holds
 * the rules: what each kind of video must measure, what its words must not do, what the reviewer is asked, and when it passes.
 * Pure and unit-tested. The first UP bulletin (31 Dec 2026: 3:29 long, Assam and Kashmir in a UP bulletin, 50 seconds without
 * narration, a promised story missing, a line repeated after the sign-off) is a test case that must fail.
 */

export const VIDEO_KINDS = ['clip', 'package', 'package3d', 'package-wide', 'textcard', 'card', 'bulletin', 'xvideo'] as const
export type VideoKind = (typeof VIDEO_KINDS)[number]

interface Limits {
  /** Seconds. */
  min: number
  max: number
  shape: 'vertical' | 'wide' | 'any'
  /** A picture standing still longer than this fails; 0 = still pictures are part of the format. */
  frozen: number
  /** Longest stretch with nobody speaking (heard in pieces of 8 to 15 seconds); 0 = speech is not needed. */
  speechGap: number
  /** Longest stretch of silence. */
  silence: number
}

export const LIMITS: Record<VideoKind, Limits> = {
  clip: { min: 6, max: 90, shape: 'vertical', frozen: 5, speechGap: 0, silence: 5 },
  package: { min: 30, max: 100, shape: 'vertical', frozen: 5, speechGap: 20, silence: 3 },
  package3d: { min: 30, max: 60.5, shape: 'vertical', frozen: 5, speechGap: 12, silence: 3 },
  'package-wide': { min: 30, max: 200, shape: 'wide', frozen: 5, speechGap: 12, silence: 3 },
  textcard: { min: 6, max: 60, shape: 'vertical', frozen: 0, speechGap: 0, silence: 5 },
  card: { min: 4.5, max: 45, shape: 'vertical', frozen: 0, speechGap: 0, silence: 7 },
  // A bulletin from 4 minutes: the one the owner passed on 1 Jan 2027 (sample 6) runs 4:43 with seven stories.
  bulletin: { min: 240, max: 900, shape: 'wide', frozen: 6, speechGap: 25, silence: 4 },
  xvideo: { min: 6, max: 140, shape: 'any', frozen: 0, speechGap: 0, silence: 5 },
}

/** Kinds that a narrator carries: repeats, words after the sign-off and unnarrated stretches are faults there. */
const NARRATED: ReadonlySet<VideoKind> = new Set<VideoKind>(['package', 'package3d', 'package-wide', 'bulletin'])
/** A bulletin's narrator explains the stories: at least this share of its length is her voice, and this many words per story. */
export const BULLETIN_NARRATOR_SHARE = 0.35
export const BULLETIN_WORDS_PER_STORY = 30

export interface Measured {
  duration: number
  width: number
  height: number
  fps: number
  hasAudio: boolean
  audioDuration: number | null
  kbps: number
  black: [number, number][]
  frozen: [number, number][]
  silent: [number, number][]
  cuts: number
  lufs: number | null
  peak: number | null
}

export interface Heard {
  start: number
  end: number
  text: string
}

export interface ScriptItem {
  headline: string
  narration: string
}

export interface VideoMeta {
  id: string
  kind: VideoKind
  title: string
  description: string
  caption: string
  /** What the video says it is about, e.g. "आज UP में क्या हुआ: उत्तर प्रदेश की खबरें"; every story must belong to it. */
  subject: string
  script: ScriptItem[]
  /** What the words may be checked against (the report, the agency's text). */
  source: string
  attempt: number
  /** What the caller can still mend in this very file: 'title', 'captions', 'length'. A fault with a repair left is mended and looked at again. */
  repairs: Repair[]
  /** The desks that already passed this video before its last repair, signed by the site (pass.ts); '' = ask them all. */
  carry: string
}

export const REPAIRS = ['title', 'captions', 'length'] as const
export type Repair = (typeof REPAIRS)[number]

export interface Reason {
  code: string
  what: string
  /** Who stopped it: a desk of desks.ts, or 'machine' for a measured rule. */
  desk?: string
  /** A small fault (owner 2 Jan 2027): written down, and mended when that is easy, but never a reason to keep the video back. */
  small?: boolean
  /** The repair that mends it. */
  fix?: Repair
}

/** What the workflow can change by itself in the next try. */
export interface Fixes {
  loudness?: boolean
  /** Cut the video to this many seconds. */
  maxSeconds?: number
  dropCaptions?: boolean
  /** Caption strips (or a headline) with wrong words, and the right ones when the desk is sure ('' = leave that strip out). */
  captions?: { at: string; text: string; right: string }[]
  title?: string
  /** Stories (0-based, in script order) that do not belong. */
  dropStories?: number[]
}

export const num = (v: unknown, d = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : d)
export const str = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '')
const spans = (v: unknown): [number, number][] => (Array.isArray(v) ? v.filter((x): x is [number, number] => Array.isArray(x) && typeof x[0] === 'number' && typeof x[1] === 'number').slice(0, 200) : [])

export function readMeta(raw: unknown): VideoMeta | null {
  const o = (raw ?? {}) as Record<string, unknown>
  const id = str(o.id, 200)
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/i.test(id) || !VIDEO_KINDS.includes(o.kind as VideoKind) || !str(o.title, 300)) return null
  return {
    id,
    kind: o.kind as VideoKind,
    title: str(o.title, 300),
    description: str(o.description, 4000),
    caption: str(o.caption, 2500),
    subject: str(o.subject, 300),
    script: (Array.isArray(o.script) ? o.script : []).slice(0, 20).map((s) => ({ headline: str((s as ScriptItem)?.headline, 300), narration: str((s as ScriptItem)?.narration, 1500) })),
    source: str(o.source, 6000),
    attempt: Math.min(9, Math.max(1, Math.round(num(o.attempt, 1)))),
    repairs: REPAIRS.filter((r) => Array.isArray(o.repairs) && o.repairs.includes(r)),
    carry: str(o.carry, 20_000),
  }
}

export function readMeasured(raw: unknown): Measured | null {
  const o = (raw ?? {}) as Record<string, unknown>
  if (!(num(o.duration) > 0) || !(num(o.width) > 0) || !(num(o.height) > 0)) return null
  return {
    duration: num(o.duration), width: num(o.width), height: num(o.height), fps: num(o.fps), hasAudio: o.hasAudio === true,
    audioDuration: typeof o.audioDuration === 'number' ? o.audioDuration : null, kbps: num(o.kbps),
    black: spans(o.black), frozen: spans(o.frozen), silent: spans(o.silent), cuts: num(o.cuts),
    lufs: typeof o.lufs === 'number' ? o.lufs : null, peak: typeof o.peak === 'number' ? o.peak : null,
  }
}

export function readHeard(raw: unknown): Heard[] {
  return (Array.isArray(raw) ? raw : [])
    .map((s) => s as Record<string, unknown>)
    .filter((s) => typeof s.start === 'number' && typeof s.end === 'number' && typeof s.text === 'string')
    .slice(0, 400)
    .map((s) => ({ start: s.start as number, end: s.end as number, text: (s.text as string).slice(0, 500) }))
}

export const at = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`
const secs = (s: number) => `${Math.round(s * 10) / 10} s`

/** The measurable faults of the file. */
export function checkMeasured(kind: VideoKind, m: Measured): { reasons: Reason[]; fixes: Fixes } {
  const l = LIMITS[kind]
  const reasons: Reason[] = []
  const fixes: Fixes = {}
  const bad = (code: string, what: string, more: Partial<Reason> = {}) => reasons.push({ code, what, ...more })
  // A second or two under the minimum is no reason to keep a video back.
  if (m.duration < l.min) bad('too-short', `${at(m.duration)} long, this format needs at least ${at(l.min)}`, m.duration >= l.min * 0.85 ? { small: true } : {})
  if (m.duration > l.max) {
    bad('too-long', `${at(m.duration)} long, this format takes at most ${at(l.max)}`, kind === 'clip' ? { fix: 'length' } : {})
    if (kind === 'clip') fixes.maxSeconds = 60
  }
  const vertical = m.width === 1080 && m.height === 1920
  const wide = m.width === 1920 && m.height === 1080
  if (l.shape === 'vertical' && !vertical) bad('shape', `${m.width}x${m.height}, should be 1080x1920`)
  if (l.shape === 'wide' && !wide) bad('shape', `${m.width}x${m.height}, should be 1920x1080`)
  if (m.fps && m.fps < 23) bad('frame-rate', `${m.fps} frames a second`, m.fps >= 15 ? { small: true } : {})
  if (!m.hasAudio) bad('no-sound', 'the file has no sound track')
  else if (m.audioDuration !== null && m.duration - m.audioDuration > 2) bad('sound-ends-early', `the sound stops ${secs(m.duration - m.audioDuration)} before the picture`)
  for (const [a, b] of m.black) if (b - a >= 0.8 && b < m.duration + 1) { bad('black-picture', `black from ${at(a)} for ${secs(b - a)}`); break }
  if (l.frozen) for (const [a, b] of m.frozen) if (b - a > l.frozen) { bad('frozen-picture', `the picture stands still from ${at(a)} for ${secs(b - a)}`); break }
  for (const [a, b] of m.silent) if (b - a > l.silence) { bad('silence', `silence from ${at(a)} for ${secs(b - a)}`); break }
  if (m.hasAudio && m.lufs !== null) {
    // Platforms play near -14 LUFS; under -27 a phone viewer hears almost nothing, over -8 it is distorted.
    if (m.lufs < (kind === 'card' || kind === 'textcard' ? -34 : -27)) { bad('too-quiet', `the sound is very low (${m.lufs} LUFS)`); fixes.loudness = true }
    if (m.lufs > -8) { bad('too-loud', `the sound is too loud (${m.lufs} LUFS)`); fixes.loudness = true }
  }
  return { reasons, fixes }
}

const words = (t: string) => t.normalize('NFC').toLowerCase().replace(/[^\p{L}\p{M}\p{N}\s]/gu, ' ').split(/\s+/).filter(Boolean)

/** A run of at least `n` words said twice (not overlapping), as text with the two times; null when there is none. */
export function repeatedLine(heard: Heard[], n = 6): { text: string; first: number; second: number } | null {
  const all: { w: string; t: number }[] = heard.flatMap((s) => {
    const ws = words(s.text)
    return ws.map((w, i) => ({ w, t: s.start + ((s.end - s.start) * i) / Math.max(1, ws.length) }))
  })
  const seen = new Map<string, number>()
  for (let i = 0; i + n <= all.length; i++) {
    const run = all.slice(i, i + n)
    if (new Set(run.map((x) => x.w)).size < Math.ceil(n * 0.6)) continue // "नहीं नहीं नहीं …" is a speaker's own
    const key = run.map((x) => x.w).join(' ')
    const before = seen.get(key)
    if (before !== undefined && i - before >= n) return { text: key, first: all[before].t, second: all[i].t }
    if (before === undefined) seen.set(key, i)
  }
  return null
}

/** The longest stretch with nobody speaking, away from the last 2.5 seconds. */
export function longestSpeechGap(heard: Heard[], duration: number): { from: number; seconds: number } {
  let from = 0
  let best = { from: 0, seconds: 0 }
  for (const s of [...heard, { start: Math.max(0, duration - 2.5), end: duration, text: '' }]) {
    if (s.start - from > best.seconds) best = { from, seconds: s.start - from }
    from = Math.max(from, s.end)
  }
  return best
}

/** Is a transcript only the hint that was sent with the sound (what the model answers on noise)? */
export function isEcho(text: string, hint: string): boolean {
  const a = words(text)
  const b = new Set(words(hint))
  return a.length >= 4 && b.size >= 4 && a.filter((w) => b.has(w)).length / a.length > 0.85
}

/** From this many words on, a run said twice is a whole line, not a phrase. */
const WHOLE_LINE = 9

const SIGN_OFF = /नमस्कार|नमस्ते|धन्यवाद/

/** Share of a line's words that were heard anywhere in the video. */
export function heardShare(line: string, heard: Heard[]): number {
  const want = words(line)
  if (!want.length) return 1
  const got = new Set(heard.flatMap((s) => words(s.text)))
  return want.filter((w) => got.has(w)).length / want.length
}

/** An agency's name in our words (owner 30 Dec 2026: no agency credit anywhere). Speech is not read: a speaker may say one. */
export const AGENCY = /\b(IANS|ANI|PTI|UNI)\b|आईएएनएस|एएनआई|पीटीआई/

export function checkWords(meta: VideoMeta, m: Measured, heard: Heard[]): { reasons: Reason[]; fixes: Fixes } {
  const l = LIMITS[meta.kind]
  const reasons: Reason[] = []
  const bad = (code: string, what: string, more: Partial<Reason> = {}) => reasons.push({ code, what, ...more })
  const agency = `${meta.title}\n${meta.description}\n${meta.caption}`.match(AGENCY)
  if (agency) bad('agency-credit', `the text names an agency (${agency[0]})`)
  if (!NARRATED.has(meta.kind)) return { reasons, fixes: {} }
  if (!heard.length) bad('no-narration', 'no speech was heard')
  else {
    const gap = longestSpeechGap(heard, m.duration)
    if (l.speechGap && gap.seconds > l.speechGap) bad('no-narration', `nobody speaks from ${at(gap.from)} for ${secs(gap.seconds)}`)
    const twice = repeatedLine(heard)
    // A phrase of six words comes back in any script; a whole sentence said twice is a mistake.
    if (twice) bad('repeated-line', `"${twice.text}" is said at ${at(twice.first)} and again at ${at(twice.second)}`, repeatedLine(heard, WHOLE_LINE) ? {} : { small: true })
    const i = heard.findLastIndex((s) => SIGN_OFF.test(s.text))
    if (i >= 0 && heard[i].start > m.duration * 0.6) {
      const after = words(`${heard[i].text.split(SIGN_OFF).pop() ?? ''} ${heard.slice(i + 1).map((s) => s.text).join(' ')}`)
      if (after.length >= 4) bad('after-sign-off', `the video goes on talking after the sign-off: "${after.slice(0, 8).join(' ')}"`)
    }
  }
  const lines = meta.script.filter((s) => s.narration)
  const lost = lines.filter((s) => heardShare(s.narration, heard) < 0.45)
  if (lines.length && lost.length > lines.length / 4) bad('narration-not-heard', `the narrator's line is not in the sound: "${lost[0].narration.slice(0, 80)}"`)
  if (meta.kind === 'bulletin') {
    const count = meta.script.reduce((a, s) => a + words(s.narration).length, 0)
    const share = count / 2.4 / m.duration // a Hindi newsreader says about 2.4 words a second
    if (!meta.script.length) bad('no-script', 'a bulletin is checked story by story: send its script')
    else if (share < BULLETIN_NARRATOR_SHARE) bad('thin-narration', `the narrator speaks about ${Math.round(share * 100)}% of the time, a bulletin needs ${Math.round(BULLETIN_NARRATOR_SHARE * 100)}%`)
    const thin = meta.script.filter((s) => words(s.narration).length < BULLETIN_WORDS_PER_STORY)
    if (meta.script.length && thin.length > meta.script.length / 3) bad('stories-not-explained', `${thin.length} of ${meta.script.length} stories have fewer than ${BULLETIN_WORDS_PER_STORY} narrated words`)
  }
  return { reasons, fixes: {} }
}

// ── the log for Admin > IANS Video ──

export const QUALITY_LOG_KEY = 'videoQualityLog'
/** Admin's stop switch: 'off' stops every video before it is published. It never skips the check. */
export const VIDEO_PUBLISH_KEY = 'videoPublish'

export interface QualityEntry {
  at: string
  id: string
  kind: string
  title: string
  attempt: number
  pass: boolean
  /** Each desk's mark out of 10; a desk that was not asked (an earlier one had stopped the video) is left out. */
  desks: Record<string, { pass: boolean; score: number }>
  reasons: string[]
}

export function parseQualityLog(raw: string | null): QualityEntry[] {
  if (!raw) return []
  try {
    const v = JSON.parse(raw) as unknown
    return Array.isArray(v) ? v.filter((e): e is QualityEntry => !!e && typeof e.at === 'string' && typeof e.title === 'string' && typeof e.pass === 'boolean' && Array.isArray(e.reasons)) : []
  } catch {
    return []
  }
}

/** Newest first, at most 120 entries (about three days). */
export function addQualityEntry(log: QualityEntry[], e: QualityEntry): QualityEntry[] {
  return [{ ...e, title: e.title.slice(0, 140), reasons: e.reasons.slice(0, 6).map((r) => r.slice(0, 240)) }, ...log].slice(0, 120)
}
