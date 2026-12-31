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
  bulletin: { min: 480, max: 900, shape: 'wide', frozen: 6, speechGap: 25, silence: 4 },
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
}

export interface Reason {
  code: string
  what: string
}

/** What the workflow can change by itself in the next try. */
export interface Fixes {
  loudness?: boolean
  /** Cut the video to this many seconds. */
  maxSeconds?: number
  dropCaptions?: boolean
  title?: string
  /** Stories (0-based, in script order) that do not belong. */
  dropStories?: number[]
}

const num = (v: unknown, d = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : d)
const str = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '')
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

const at = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`
const secs = (s: number) => `${Math.round(s * 10) / 10} s`

/** The measurable faults of the file. */
export function checkMeasured(kind: VideoKind, m: Measured): { reasons: Reason[]; fixes: Fixes } {
  const l = LIMITS[kind]
  const reasons: Reason[] = []
  const fixes: Fixes = {}
  const bad = (code: string, what: string) => reasons.push({ code, what })
  if (m.duration < l.min) bad('too-short', `${at(m.duration)} long, this format needs at least ${at(l.min)}`)
  if (m.duration > l.max) {
    bad('too-long', `${at(m.duration)} long, this format takes at most ${at(l.max)}`)
    if (kind === 'clip') fixes.maxSeconds = 60
  }
  const vertical = m.width === 1080 && m.height === 1920
  const wide = m.width === 1920 && m.height === 1080
  if (l.shape === 'vertical' && !vertical) bad('shape', `${m.width}x${m.height}, should be 1080x1920`)
  if (l.shape === 'wide' && !wide) bad('shape', `${m.width}x${m.height}, should be 1920x1080`)
  if (m.fps && m.fps < 23) bad('frame-rate', `${m.fps} frames a second`)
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

const SIGN_OFF = /नमस्कार|नमस्ते|धन्यवाद/

/** Share of a line's words that were heard anywhere in the video. */
export function heardShare(line: string, heard: Heard[]): number {
  const want = words(line)
  if (!want.length) return 1
  const got = new Set(heard.flatMap((s) => words(s.text)))
  return want.filter((w) => got.has(w)).length / want.length
}

/** An agency's name in our words (owner 30 Dec 2026: no agency credit anywhere). Speech is not read: a speaker may say one. */
const AGENCY = /\b(IANS|ANI|PTI|UNI)\b|आईएएनएस|एएनआई|पीटीआई/

export function checkWords(meta: VideoMeta, m: Measured, heard: Heard[]): { reasons: Reason[]; fixes: Fixes } {
  const l = LIMITS[meta.kind]
  const reasons: Reason[] = []
  const bad = (code: string, what: string) => reasons.push({ code, what })
  const agency = `${meta.title}\n${meta.description}\n${meta.caption}`.match(AGENCY)
  if (agency) bad('agency-credit', `the text names an agency (${agency[0]})`)
  if (!NARRATED.has(meta.kind)) return { reasons, fixes: {} }
  if (!heard.length) bad('no-narration', 'no speech was heard')
  else {
    const gap = longestSpeechGap(heard, m.duration)
    if (l.speechGap && gap.seconds > l.speechGap) bad('no-narration', `nobody speaks from ${at(gap.from)} for ${secs(gap.seconds)}`)
    const twice = repeatedLine(heard)
    if (twice) bad('repeated-line', `"${twice.text}" is said at ${at(twice.first)} and again at ${at(twice.second)}`)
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

const FORMAT: Record<VideoKind, string> = {
  clip: 'A single news clip as a vertical Short: one agency video with its own sound, a headline band at the top, Hindi captions and a closing ask. It has no narrator and needs none. A clip of a celebrity or of scenery may have no speech.',
  package: 'A narrated Hindi news package as a vertical Short: a narrator (voice-over) links two to four real clips or pieces of footage. The narrator must make the story clear to someone who knows nothing about it, and the clips must fit what she says.',
  package3d: 'A narrated Hindi news package as a vertical Short made of 3D graphics, maps, numbers and real photos, with a narrator throughout.',
  'package-wide': 'The 16:9 version of a narrated Hindi news package made of graphics, maps, numbers and real photos.',
  textcard: 'A short vertical text Reel: a headline and a few facts on designed cards, perhaps with a voice-over. Still text pictures are the format, not a fault. Its text may be English or Hindi.',
  card: "A statement card: a leader's exact words with the leader's photo, name and post, moving slightly for about 6 seconds with music, perhaps read out. A still picture is the format, not a fault.",
  bulletin: 'A long 16:9 Hindi TV news bulletin of 8 to 14 minutes: opening, headlines, then story after story, each explained by a narrator or presenter with short bytes, name straps and clean cuts.',
  xvideo: 'A short news video for X: a photo, a headline and a few points with music or a voice-over.',
}

export function buildReviewPrompt(meta: VideoMeta): string {
  const captioned = meta.kind === 'clip' || meta.kind === 'package' || meta.kind === 'package3d' || meta.kind === 'package-wide' || meta.kind === 'bulletin'
  return [
    'You are the senior producer of a national Hindi TV news channel, known for sending work back. You decide whether a finished video may be published. The owner publishes only videos that look professional; a poor one is made again. Name only faults you can see in the frames or read in the words given to you. Never invent a fault, and never excuse one.',
    `FORMAT: ${FORMAT[meta.kind]}`,
    'You get: the title and text it goes out with, the script when there is one, what was said (speech-to-text with times; small spelling errors there are the transcriber\'s), and contact sheets of frames in time order with the time of each frame.',
    'Work through these steps and answer each in the JSON.',
    `1. "screen": read every different ${captioned ? 'headline, caption strip and name strap' : 'text'} in the frames, letter by letter, and copy the ones that are wrong: garbled or meaningless Hindi, a word that does not exist, a wrong name, text cut off or covered by other text. ${captioned ? 'Caption strips are burned into the video by us from automatic speech-to-text, so a wrong word there is OUR fault, seen by every viewer. Compare each strip with what the speaker says and with plain sense: "राजनाद" for राजनाथ, "गंभी" for गांधी or "साथ करा है" in place of a real sentence are faults. A piece of a longer sentence is normal; only wrong words count.' : 'Text that is still appearing (animated in) is normal.'} An empty list means all text is right.`,
    '2. "stories": for each story of the script (or the one story): what it is about, who speaks and what they are, where it happened, and whether it belongs to the subject and title. A video named for Uttar Pradesh (UP) may hold only events in UP and statements about UP politics or people; another state\'s news, or a remark about another state, does not belong, even when a UP leader is named in passing.',
    '3. "variety": false when a video that promises several stories of the day mostly shows one person at one event.',
    '4. "title_ok": is everything the title and the opening promise really in the video, and is nothing exaggerated or wrong?',
    '5. "clear": would a viewer who knows nothing understand what happened, who, where and why it matters?',
    '6. LOOK: is the text readable and well placed; are the pictures sharp, not stretched, and about the story; is the frame well used, or mostly empty; does it look designed by a news channel or like a template with nothing in it? A blurred copy of the clip around a vertical clip is our format. A reporter\'s microphone with a channel\'s name on it is part of the scene, not a watermark.',
    '7. PICTURES: another outlet\'s logo or watermark laid over the picture, a logo used as decoration, the flag or colours of India on a story that has nothing to do with India, cheerful stock footage on a sad story, a picture of something or someone else, blood or a badly hurt or dead person, an AI presenter whose mouth does not fit.',
    'Compare names, posts and numbers only with the text given here, never with your own memory of who holds a post: it is out of date.',
    'SCORES, whole numbers 1 to 10, use the whole scale: "look", "story" (is it clear and worth watching), "script" (the words on screen and in the narration: correct, natural Hindi), "fit" (stories and title belong together). 9-10 = a national channel would run it as it is. 7-8 = professional, small blemishes. 6 = usable but plainly weak. 4-5 = amateurish. 1-3 = unusable.',
    '"problems": every fault, worst first. "block" = this alone makes the video unfit to publish: a story that does not belong, a promise not kept, a wrong name or number, two or more captions with wrong or meaningless words, broken or unreadable text, pictures of something else, another outlet\'s watermark, a story nobody could follow, a bad taste picture. Everything smaller is "minor".',
    '"better_title": only when the title is a fault: a Hindi title of at most 80 characters that says exactly what the video shows, with no exaggeration; else "".',
    'Answer JSON only: {"screen": [{"at": "0:12", "text": "as on screen", "wrong": "what is wrong"}], "stories": [{"n": 1, "about": "few English words", "speaker": "", "place": "", "belongs": true}], "variety": true, "title_ok": true, "clear": true, "problems": [{"severity": "block|minor", "code": "subject|title|story|names|captions|look|pictures|taste", "where": "0:12 or story 2", "what": "one short plain English sentence"}], "scores": {"look": 0, "story": 0, "script": 0, "fit": 0}, "better_title": ""}',
  ].join('\n')
}

export function buildReviewText(meta: VideoMeta, m: Measured, heard: Heard[], frameTimes: number[][]): string {
  const said = heard.map((s) => `[${at(s.start)}] ${s.text}`).join('\n').slice(0, 12_000)
  return [
    `Title: ${meta.title}`,
    meta.subject ? `Subject: ${meta.subject}` : '',
    `Length: ${at(m.duration)}, ${m.width}x${m.height}, about ${m.cuts} hard cuts.`,
    meta.caption ? `Caption: ${meta.caption.slice(0, 900)}` : meta.description ? `Description: ${meta.description.slice(0, 900)}` : '',
    meta.script.length ? `Script:\n${meta.script.map((s, i) => `Story ${i + 1}: ${s.headline}${s.narration ? `\n  Narrator: ${s.narration}` : ''}`).join('\n')}` : 'Script: none sent.',
    meta.source ? `Source text:\n${meta.source}` : '',
    `What is said:\n${said || '(no speech was heard)'}`,
    frameTimes.length ? `Contact sheets: ${frameTimes.map((t, i) => `sheet ${i + 1} at ${t.map(at).join(', ')}`).join('; ')} (left to right, then the next row).` : 'No frames were sent.',
  ].filter(Boolean).join('\n\n')
}

export interface Review {
  stories: { n: number; about: string; belongs: boolean }[]
  titleOk: boolean
  clear: boolean
  variety: boolean
  /** Wrong texts read off the frames. */
  screen: { at: string; text: string; wrong: string }[]
  scores: { look: number; story: number; script: number; fit: number }
  problems: { severity: 'block' | 'minor'; code: string; where: string; what: string }[]
  betterTitle: string
}

/** The reviewer's JSON, or null when anything the decision needs is missing (then the video does not pass). */
export function parseReview(raw: unknown): Review | null {
  let v: Record<string, unknown>
  try {
    v = JSON.parse(String(raw ?? '').trim().replace(/^```(?:json)?\s*|\s*```$/g, '')) as Record<string, unknown>
  } catch {
    return null
  }
  const s = (v?.scores ?? {}) as Record<string, unknown>
  const score = (k: string) => { const n = Number(s[k]); return Number.isFinite(n) && n >= 1 && n <= 10 ? Math.round(n) : NaN }
  const scores = { look: score('look'), story: score('story'), script: score('script'), fit: score('fit') }
  if (Object.values(scores).some((n) => Number.isNaN(n)) || typeof v.title_ok !== 'boolean' || !Array.isArray(v.problems)) return null
  return {
    stories: (Array.isArray(v.stories) ? v.stories : []).slice(0, 20).map((x, i) => {
      const o = x as Record<string, unknown>
      return { n: Math.round(num(o?.n, i + 1)), about: str(o?.about, 120), belongs: o?.belongs !== false }
    }),
    titleOk: v.title_ok,
    clear: v.clear !== false,
    variety: v.variety !== false,
    screen: (Array.isArray(v.screen) ? v.screen : []).slice(0, 20).map((x) => {
      const o = x as Record<string, unknown>
      return { at: str(o?.at, 12), text: str(o?.text, 120), wrong: str(o?.wrong, 120) }
    }).filter((x) => x.text && x.wrong),
    scores,
    problems: v.problems.slice(0, 12).map((x) => {
      const o = x as Record<string, unknown>
      return { severity: o?.severity === 'block' ? ('block' as const) : ('minor' as const), code: str(o?.code, 20) || 'other', where: str(o?.where, 40), what: str(o?.what, 240) }
    }).filter((p) => p.what),
    betterTitle: str(v.better_title, 100),
  }
}

/** The bar: no blocking fault, every story belongs, the title keeps its promise, no score under 6 and an average of at least 7. */
export const MIN_SCORE = 6
export const MIN_AVERAGE = 7
export const WRONG_TEXTS = 2

const DEV = /[\u0900-\u097F]/

export function decide(meta: VideoMeta, measured: { reasons: Reason[]; fixes: Fixes }, said: { reasons: Reason[] }, review: Review | null): { pass: boolean; reasons: Reason[]; fixes: Fixes; notes: string[] } {
  const reasons = [...measured.reasons, ...said.reasons]
  const fixes: Fixes = { ...measured.fixes }
  if (!review) return { pass: false, reasons: [...reasons, { code: 'check-failed', what: 'the reviewer gave no readable answer' }], fixes, notes: [] }
  const where = (w: string) => (w ? ` (${w})` : '')
  for (const p of review.problems) if (p.severity === 'block') reasons.push({ code: p.code, what: `${p.what}${where(p.where)}` })
  const out = review.stories.filter((s) => !s.belongs)
  if (out.length) {
    fixes.dropStories = out.map((s) => s.n - 1).filter((n) => n >= 0 && n < Math.max(1, meta.script.length))
    if (!reasons.some((r) => r.code === 'subject')) reasons.push({ code: 'subject', what: `does not belong here: ${out.map((s) => s.about).join('; ')}` })
  }
  if (!review.titleOk && !reasons.some((r) => r.code === 'title')) reasons.push({ code: 'title', what: 'the title promises something the video does not have' })
  // Two wrong texts on screen are enough: the viewer reads them even with the sound off.
  if (review.screen.length >= WRONG_TEXTS && !reasons.some((r) => r.code === 'captions' || r.code === 'names')) reasons.push({ code: 'captions', what: `wrong words on screen: ${review.screen.slice(0, 3).map((x) => `"${x.text}" (${x.at})`).join(', ')}` })
  if (!review.clear && !reasons.some((r) => r.code === 'story')) reasons.push({ code: 'story', what: 'a new viewer would not understand the story' })
  if (!review.variety && (meta.kind === 'bulletin' || /बड़ी ख़?बरें|क्या हुआ|बुलेटिन/.test(meta.title))) reasons.push({ code: 'variety', what: 'it promises the stories of the day but mostly shows one person at one event' })
  const low = Object.entries(review.scores).filter(([, n]) => n < MIN_SCORE)
  const avg = Object.values(review.scores).reduce((a, b) => a + b, 0) / 4
  if (low.length) reasons.push({ code: 'low-score', what: low.map(([k, n]) => `${k} ${n} of 10`).join(', ') })
  else if (avg < MIN_AVERAGE) reasons.push({ code: 'low-score', what: `average ${avg.toFixed(1)} of 10, needs ${MIN_AVERAGE}` })
  if (reasons.some((r) => r.code === 'captions')) fixes.dropCaptions = true
  const t = review.betterTitle
  if (reasons.some((r) => r.code === 'title') && t.length >= 10 && t.length <= 90 && DEV.test(t) && !AGENCY.test(t) && !/https?:|\bAI\b/i.test(t)) fixes.title = t
  return { pass: reasons.length === 0, reasons, fixes, notes: review.problems.filter((p) => p.severity === 'minor').map((p) => `${p.what}${where(p.where)}`) }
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
  scores: Review['scores'] | null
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
