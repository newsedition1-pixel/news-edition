/**
 * The script of a TV-style news package with a studio anchor (owner 2 Jan 2027, with his own "Bangladesh News Package" as the
 * pattern: "news package aise ya isse accha bnaao", "is news format me anchor k saath"; the sample he approved that day told
 * the UP seat talks). One story from up to three clips: the anchor opens it, the narrator tells it over footage in short chapters with a
 * lower third each, the people concerned speak with Hindi subtitles, figures and positions get a screen of their own, and it
 * ends with what comes next and a question. ians/tv-package.mjs sends the clips' texts and timed transcripts and how much
 * footage there is; the model writes, this module checks (pure, unit-tested), and a second call checks every line against the source.
 *
 * Length follows the footage: `maxChars` is what the pictures can carry without one being shown twice (a shorter package is better than
 * repeated shots). A part that cannot be used (a board, a share, a byte, a ticker line) is left out; a wrong fact in the title,
 * the opening or the ticker stops the script.
 */
import { blockedReason } from '../quotes/quotes'
import { repeatedLines, roundSpoken, strayNumbers, type StoryByte, type StorySegment } from './haryanaPlan'

export interface TvSource {
  /** The clips, main one first: headline and agency text. */
  clips: { title: string; text: string }[]
  segments: StorySegment[]
  /** Narrator characters the footage can carry. */
  maxChars: number
  place: string
  politics: boolean
  note: string
}

export interface TvByte extends StoryByte {
  name: string
  post: string
}

export interface TvPoint { mark: string; text: string }
export interface TvShare { title: string; whole: number; part: number; inner: number; labels: { whole: string; part: string; inner: string } }

export interface TvChapter {
  say: string
  /** Everybody the chapter names, null when the list is not sure: only their own faces may be shown with it (ians/tv.mjs mayShow). */
  people: string[] | null
  /** The lower third: a small tag over one line. */
  tag: string
  line: string
  byte: TvByte | null
  board?: { title: string; points: TvPoint[] }
  share?: TvShare
}

export interface TvPlan {
  title: string
  topic: string
  /** Numbers of the clips that truly show this story; only their pictures are used. */
  clips: number[]
  /** For each clip, the people its own headline and text name, and whether the second check confirmed the list. */
  clipPeople: string[][]
  clipPeopleSure: boolean[]
  /** chapters[0] is what the anchor says. */
  chapters: TvChapter[]
  ticker: string[]
  outro: string
}

const DEV = /[\u0900-\u097F]/
const BAD = /(साबित हो|गद्दार|देशद्रोही|दरिंदा|हैवान|राक्षस|IANS|आईएएनएस|\bANI\b|\bPTI\b|एएनआई|पीटीआई|\bAI\b|एजेंसी|https?:|www\.)/i
const CLAIMED = /(कहा|कहना|बोले|बोलीं|आरोप|दावा|बताया|के मुताबिक|के अनुसार|पलटवार|निशाना|तंज)/
export const CHAPTERS_MIN = 3
export const CHAPTERS_MAX = 7
/** What the anchor says: about 6 to 11 seconds, paid by the second when a new clip of her is made. */
export const OPEN_MAX = 150
export const OPEN_MIN = 55
/** A line that only leads to somebody's own voice; without that voice it says nothing. Kept in step with ians/tv.mjs. */
export const introOnly = (say: string) => /(ये|यह|इस तरह|क्या(?: कुछ)?) (?:कहा|बोले|बोलीं|बताया)\s*[।:]?$|सुनिए\s*[।:]?$|सुनते हैं\s*[।:]?$/.test(say.trim())
const SAY_MAX = 240
const BYTE_MIN_S = 3
const BYTE_MAX_S = 14
const BYTES_MAX = 3

const clean = (v: unknown) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : '')
const obj = (v: unknown) => (v && typeof v === 'object' && !Array.isArray(v) ? v : {}) as Record<string, unknown>
const pairsOf = (t: string) => { const s = t.normalize('NFC').replace(/[^\p{L}\p{M}\p{N}]/gu, ''); return new Map(Array.from({ length: Math.max(0, s.length - 1) }, (_, i) => [`${s.slice(i, i + 2)}${i}`, s.slice(i, i + 2)])) }
/** How alike two writings of the same words are, 0 to 1 (pairs of letters in common). */
export function alike(a: string, b: string): number {
  const x = [...pairsOf(a).values()]
  const y = [...pairsOf(b).values()]
  const n = x.length + y.length
  let hit = 0
  for (const p of x) { const k = y.indexOf(p); if (k >= 0) { hit++; y.splice(k, 1) } }
  return n ? (2 * hit) / n : 0
}
/** A heard line in right spelling, only when it is still the same words ("गडबंदन" → "गठबंधन"), with the same numbers; else as heard. */
export function respell(heard: string, fixed: unknown): string {
  const f = clean(fixed)
  return f && DEV.test(f) && Math.abs(f.length - heard.length) <= Math.max(4, heard.length * 0.15) && alike(heard, f) >= 0.68 && !strayNumbers(f, heard).length ? f : heard
}
const sourceText = (src: TvSource) => `${src.clips.map((c) => `${c.title}\n${c.text}`).join('\n')}\n${src.segments.map((s) => s.text).join('\n')}`

export function tvPrompt(src: TvSource): { system: string; user: string } {
  return {
    system: [
      'You are the producer of a Hindi TV news package of one to two minutes about ONE story. A studio anchor opens it, a narrator (the same voice) tells it over footage in short chapters, and the people concerned speak in between in their own recorded voice.',
      'Use ONLY facts stated in the source below (headlines, texts, transcript). No opinion, no guess, no advice, no number, name, place or date that is not there. Simple spoken TV Hindi in Devanagari, short sentences, digits for numbers. Never name a news agency or a news outlet; "मीडिया रिपोर्ट्स के मुताबिक" is fine when the source itself reports second-hand.',
      'Give every claim, charge and promise to the person who made it ("अखिलेश यादव ने कहा कि", "का आरोप है कि"); a claim is never told as a fact, in the title and the ticker too. Take no side. Crime: what the police or the complainant say; never name an accused or a suspect, never call anyone guilty. Never name a child. No religious group, no caste, no insult, no gory detail.',
      '"title": the story\'s name for the opening screen, at most 26 characters ("यूपी: सीटों का संग्राम"); catchy but true. "topic": the subject in at most 16 characters ("यूपी चुनाव 2027").',
      `"chapters": ${CHAPTERS_MIN} to ${CHAPTERS_MAX}, at most ${src.maxChars} characters of "say" in all (that is how much footage there is; fewer is fine, padding is not). Each: {"say": what is spoken, one to three sentences, at most ${SAY_MAX - 20} characters, "tag": at most 16 characters, a place or a label ("नई दिल्ली", "आगे क्या"), "line": the chapter in at most 38 characters for the lower third, "byte": null or the person who speaks right after it}.`,
      `Chapter 1 is the anchor's opening: the news itself in one or two sentences, ${OPEN_MIN} to ${OPEN_MAX - 10} characters, no greeting (she has greeted already), no byte. The last chapter says where the matter stands now or what comes next, no byte. Say nothing twice.`,
      `"byte": {"from": first transcript number, "to": last transcript number, "name": the speaker's name, "post": their post with its party or organisation as the source gives it ("सांसद, कांग्रेस", "महासचिव, किसान यूनियन"), at most 46 characters, "" when the source gives a post like महासचिव without saying of what, "role": "official" or "public", "words": [the lines]}. At most ${BYTES_MAX} in all. Consecutive transcript lines of one speaker, 4 to 12 seconds, a complete statement and the most telling one. The transcript also holds a news agency narrator who describes events in the third person: that voice is NEVER a byte. The chapter before a byte introduces the person by name and the subject, and never says what they then say. When two sides speak in the clips, give each side one; when several clips each have their own speaker on this story, take two or three bytes, each from another clip. If you are not sure who speaks, leave it out.`,
      'What one person said gets a chapter of its own that names only that person: two people\'s statements in one chapter leave it without a picture, since only the person named may be shown.',
      'In "words" of a byte, give each of its transcript lines once more in correct Hindi spelling (the transcript is made by a machine and misspells words and names): the same words in the same order, nothing added, left out or improved.',
      '"people" of a chapter: the full name of every person its "say" and "line" name, [] when none. "clip_people": for each clip, in order, the full name of every person its headline and text name, speakers in lists ("Byte: …", "बाइट- …") included, [] when none; miss nobody.',
      '"clips": the numbers of the clips that are about this very story (clip 0 always); their pictures are shown, those of the others are not.',
      '"share": only when the source gives a part of a whole as counts (44 of 403 seats): {"chapter": number of the chapter that says both figures (2 or later, no byte needed), "title": at most 26 characters, "whole": number, "part": number, "inner": a part of that part when the source gives one, else 0, "labels": {"whole": at most 20 characters, "part": at most 20, "inner": at most 28}}; else null.',
      '"board": {"chapter": number of a chapter (2 or later, not the share\'s) that lists two or three positions, steps or facts, "title": at most 26 characters, "points": [{"text": at most 46 characters}]} in the order they are spoken; else null.',
      '"ticker": 3 or 4 short lines of this story, at most 55 characters each, each true by itself and naming who says it when it is a claim.',
      '"outro": a short open question to the viewer about this story, at most 60 characters.',
      'Answer JSON only: {"title":"","topic":"","chapters":[{"say":"","tag":"","line":"","people":[],"byte":null}],"share":null,"board":null,"ticker":[""],"outro":"","clips":[0],"clip_people":[[]]}.',
    ].join('\n'),
    user: `${src.note ? `An earlier version of this story was stopped by the quality check for: ${src.note}\nWrite it so that this does not happen again.\n\n` : ''}${src.place ? `Place: ${src.place}\n` : ''}${src.clips.map((c, i) => `Clip ${i}\nHeadline: ${c.title}\nText: ${c.text.replace(/\s+/g, ' ').slice(0, 1800)}`).join('\n\n')}\n\nTranscript (number [clip, seconds]: words):\n${src.segments.map((s) => `${s.i} [clip ${s.clip}, ${s.start.toFixed(1)}-${s.end.toFixed(1)}]: ${s.text}`).join('\n') || '(none)'}`,
  }
}

const bare = (t: string) => ` ${t.normalize('NFC').replace(/़/g, '').replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ').trim()} `
/** A name as the text has it: in one piece, or every part of it. */
export const inText = (text: string, name: string) => { const t = bare(text); const n = bare(name); return n.trim().length > 1 && (t.includes(n) || n.trim().split(' ').every((w) => t.includes(` ${w} `))) }
const list = (v: unknown) => (Array.isArray(v) ? v : []).map(clean).filter(Boolean).slice(0, 20)

/** Posts that say nothing without an organisation. An office everybody knows (सांसद, विधायक, मुख्यमंत्री, डीएम) is none of these. */
const OF_WHAT = /^(?:(?:राष्ट्रीय|प्रदेश|जिला|पूर्व|मुख्य|वरिष्ठ|सह|संयुक्त)\s+)*(?:जनरल सेक्रेटरी|महासचिव|सेक्रेटरी|सचिव|अध्यक्ष|उपाध्यक्ष|प्रेसिडेंट|प्रवक्ता|संयोजक|सदस्य|नेता|प्रभारी|कोषाध्यक्ष|पदाधिकारी|निदेशक|प्रमुख)$/
/**
 * The post for the label under a speaker: a bare "जनरल सेक्रेटरी" gets the organisation that the clip's own text writes behind it ("जनरल
 * सेक्रेटरी, ऑल इंडिया शिया पर्सनल लॉ बोर्ड"); without one, or when it does not fit, the post is left out.
 */
export function fullPost(post: string, text: string): string {
  if (!OF_WHAT.test(post)) return post.length <= 46 ? post : post.slice(0, 46).replace(/\s+\S*$/, '').replace(/[,\s]+$/, '')
  const of = text.match(new RegExp(`${post.replace(/\s+/g, '\\s+')}\\s*[,،\\-–(]\\s*([^\\n।,)]{2,})`, 'u'))?.[1].trim() ?? ''
  const full = `${post}, ${of}`
  return of && DEV.test(of) && !BAD.test(of) && full.length <= 50 ? full : ''
}

function readByte(raw: unknown, src: TvSource, used: [number, number][]): TvByte | null {
  const r = obj(raw)
  const from = Number(r.from)
  const to = Number(r.to)
  if (!Number.isInteger(from) || !Number.isInteger(to) || to < from || to - from > 10) return null
  const byNo = new Map(src.segments.map((s) => [s.i, s]))
  let segs = Array.from({ length: to - from + 1 }, (_, k) => byNo.get(from + k)).filter((s): s is StorySegment => !!s)
  if (segs.length !== to - from + 1 || segs.some((s) => s.clip !== segs[0].clip) || used.some(([a, z]) => from <= z && to >= a)) return null
  while (segs.length > 1 && segs[segs.length - 1].end - segs[0].start > BYTE_MAX_S) segs = segs.slice(0, -1)
  const start = segs[0].start
  const end = segs[segs.length - 1].end
  const name = clean(r.name).slice(0, 40)
  // A face is only given a name that this clip's own headline or text gives.
  if (!inText(`${src.clips[segs[0].clip].title} ${src.clips[segs[0].clip].text}`, name) && r.role !== 'public') return null
  const post = fullPost(clean(r.post), src.clips[segs[0].clip].text)
  const words = Array.isArray(r.words) && r.words.length === to - from + 1 ? r.words : []
  const spelled = segs.map((s, i) => respell(s.text, words[i]))
  const said = spelled.join(' ')
  if (end - start < BYTE_MIN_S || end - start > BYTE_MAX_S + 1 || !DEV.test(name) || BAD.test(`${name} ${post}`) || blockedReason(`${name} ${post} ${said}`)) return null
  used.push([from, to])
  const role = r.role === 'public' ? 'public' : 'official'
  const speaker = post ? `${name}, ${post}` : name
  return { clip: segs[0].clip, start, end, speaker, name, post: post || (role === 'public' ? 'जनता की राय' : ''), role, headline: speaker, captions: segs.map((s, i) => ({ start: Math.round((s.start - start) * 100) / 100, end: Math.round((s.end - start) * 100) / 100, text: spelled[i] })) }
}

/** Counts drawn as squares: whole numbers of the source, the part inside the whole, all of them said in that chapter. */
function readShare(raw: unknown, say: string, src: TvSource): TvShare | null {
  const r = obj(raw)
  const l = obj(r.labels)
  const [whole, part, inner] = [Number(r.whole), Number(r.part), Number(r.inner) || 0]
  const labels = { whole: clean(l.whole), part: clean(l.part), inner: clean(l.inner) }
  const title = clean(r.title)
  const shown = `${title}\n${labels.whole}\n${labels.part}\n${labels.inner}`
  const numbers = [whole, part, ...(inner ? [inner] : [])]
  if (!numbers.every((n) => Number.isInteger(n) && n > 0) || whole > 1000 || whole < 20 || part >= whole || inner > part) return null
  if (strayNumbers(numbers.join(' '), sourceText(src)).length || strayNumbers(String(part), say).length || (inner && strayNumbers(String(inner), say).length)) return null
  if (!DEV.test(title) || title.length > 30 || !labels.whole || !labels.part || (inner && !labels.inner) || labels.whole.length > 26 || labels.part.length > 26 || labels.inner.length > 34) return null
  return BAD.test(shown) || blockedReason(shown) || strayNumbers(shown, sourceText(src)).length ? null : { title, whole, part, inner, labels }
}

function readBoard(raw: unknown, src: TvSource): { title: string; points: TvPoint[] } | null {
  const r = obj(raw)
  const title = clean(r.title)
  const points = (Array.isArray(r.points) ? r.points : []).slice(0, 3).map((p) => ({ mark: '', text: clean(typeof p === 'string' ? p : obj(p).text) }))
  const all = [title, ...points.map((p) => p.text)].join('\n')
  if (!DEV.test(title) || title.length > 30 || points.length < 2 || points.some((p) => !DEV.test(p.text) || p.text.length > 56)) return null
  return BAD.test(all) || blockedReason(all) || strayNumbers(all, sourceText(src)).length ? null : { title, points }
}

/** The model's script, checked. plan null: `issues` go back to the model for one more try. */
export function checkTv(raw: unknown, src: TvSource, strict = false): { plan: TvPlan | null; issues: string[] } {
  const v = obj(raw)
  const issues: string[] = []
  const title = clean(v.title)
  const topic = clean(v.topic)
  const outro = clean(v.outro)
  if (!DEV.test(title) || title.length > 30) issues.push('title: Hindi, at most 26 characters')
  if (!DEV.test(topic) || topic.length > 20) issues.push('topic: Hindi, at most 16 characters')
  if (!DEV.test(outro) || outro.length > 70 || !/[?？]$/.test(outro)) issues.push('outro: a Hindi question, at most 60 characters')
  const used: [number, number][] = []
  const raws = (Array.isArray(v.chapters) ? v.chapters : []).map(obj)
  const chapters: TvChapter[] = raws.map((c, i) => ({
    say: clean(c.say), people: Array.isArray(c.people) ? list(c.people) : null, tag: clean(c.tag), line: clean(c.line),
    byte: i > 0 && i < raws.length - 1 && used.length < BYTES_MAX ? readByte(c.byte, src, used) : null,
  }))
  if (chapters.length < CHAPTERS_MIN || chapters.length > CHAPTERS_MAX) issues.push(`chapters: ${CHAPTERS_MIN} to ${CHAPTERS_MAX}`)
  if (chapters.some((c) => !DEV.test(c.say) || c.say.length > SAY_MAX)) issues.push(`say: each in Hindi, at most ${SAY_MAX - 20} characters`)
  if (chapters.some((c) => !DEV.test(c.line) || c.line.length > 44 || c.tag.length > 20)) issues.push('line: Hindi, at most 38 characters; tag: at most 16')
  const open = chapters[0]?.say ?? ''
  if (open && (open.length > OPEN_MAX || open.length < OPEN_MIN)) issues.push(`chapter 1: ${OPEN_MIN} to ${OPEN_MAX - 10} characters`)
  if (/^(नमस्कार|नमस्ते)/.test(open)) issues.push('chapter 1: no greeting')
  const chars = chapters.reduce((n, c) => n + c.say.length, 0)
  if (chars > src.maxChars * 1.08) issues.push(`say: ${chars} characters in all, at most ${src.maxChars}`)
  const ticker = (Array.isArray(v.ticker) ? v.ticker : []).map(clean).filter((t) => DEV.test(t) && t.length <= 64).slice(0, 4)
  if (ticker.length < 2) issues.push('ticker: 3 or 4 Hindi lines, at most 55 characters each')
  const all = [title, topic, outro, ...ticker, ...chapters.flatMap((c) => [c.say, c.tag, c.line])].join('\n')
  if (BAD.test(all)) issues.push('no insult, no agency or outlet name, no link, no claim that something is proved')
  const blocked = blockedReason(all)
  if (blocked && (src.politics || !/violence/.test(blocked))) issues.push(`the script ${blocked}: leave that out`)
  const stray = strayNumbers(all, sourceText(src))
  if (stray.length) issues.push(`numbers that are not in the source: ${stray.slice(0, 5).join(', ')}`)
  if (src.politics && chapters.length && !CLAIMED.test(chapters.map((c) => c.say).join('\n'))) issues.push('a political story must say who claims what (ने कहा, का आरोप, का दावा)')
  const empty = chapters.flatMap((c, i) => (!c.byte && introOnly(c.say) ? [i] : []))
  if (empty.length && (strict || chapters.length - empty.length < CHAPTERS_MIN)) issues.push(`chapter ${empty.map((i) => i + 1).join(' and ')}: it only introduces a speaker, but its byte cannot be used (wrong numbers, under 3 seconds, or two people); give a right one or tell something there`)
  const twice = strict ? repeatedLines(chapters.map((c) => c.say), chapters.map((c) => c.byte)) : []
  if (twice.length) issues.push(`chapter ${twice.map((i) => i + 1).join(' and ')}: the person says this themselves; only introduce them there`)
  if (issues.length) return { plan: null, issues }

  const at = (raw2: unknown) => { const n = Number(obj(raw2).chapter) - 1; return Number.isInteger(n) && n > 0 && n < chapters.length ? n : -1 }
  const s = at(v.share)
  const share = s > 0 ? readShare(v.share, chapters[s].say, src) : null
  if (share) chapters[s].share = share
  const b = at(v.board)
  const board = b > 0 && b !== s ? readBoard(v.board, src) : null
  if (board) chapters[b].board = board
  const clips = [...new Set([0, ...(Array.isArray(v.clips) ? v.clips : []).map(Number).filter((n) => Number.isInteger(n) && n > 0 && n < src.clips.length)])]
  const given = Array.isArray(v.clip_people) ? v.clip_people : []
  const clipPeople = src.clips.map((_, i) => list(given[i]))
  const clipPeopleSure = src.clips.map((c, i) => Array.isArray(given[i]) && clipPeople[i].every((n) => inText(`${c.title} ${c.text}`, n)))
  return { plan: { title, topic, clips, clipPeople, clipPeopleSure, chapters: chapters.filter((_, i) => !empty.includes(i)), ticker, outro }, issues: [] }
}

/** The numbered lines the second call looks at, and what each one belongs to. */
export function tvLines(plan: TvPlan): { text: string; of: 'must' | 'chapter' | 'board' | 'share' | 'ticker'; i: number }[] {
  return [
    { text: plan.title, of: 'must', i: 0 },
    ...plan.chapters.flatMap((c, i) => [
      { text: `${c.say} (on screen: ${c.line})`, of: i ? ('chapter' as const) : ('must' as const), i },
      ...(c.board ? [{ text: `${c.board.title}: ${c.board.points.map((p) => p.text).join('; ')}`, of: 'board' as const, i }] : []),
      ...(c.share ? [{ text: `${c.share.title}: ${c.share.whole} ${c.share.labels.whole}; ${c.share.part} ${c.share.labels.part}${c.share.inner ? `; ${c.share.inner} ${c.share.labels.inner}` : ''}`, of: 'share' as const, i }] : []),
    ]),
    ...plan.ticker.map((text, i) => ({ text, of: 'ticker' as const, i })),
  ]
}

export function tvFactPrompt(plan: TvPlan, src: TvSource): { system: string; user: string } {
  const bytes = plan.chapters.map((c) => c.byte).filter((b): b is TvByte => !!b)
  return {
    system: 'You check a Hindi news script against its source. "lines": for each numbered line, true only if every fact in it (who, what, where, when, any number, and who is said to have said or done it) is stated in the source, and no accused person is named or called guilty; a question is true when what it assumes is in the source; a claim or charge told as a fact, without saying who makes it, is false. "bytes": for each numbered quote, true only if the words are that named person speaking for themselves, and false if they read like a news narrator describing events or if the name or post does not fit the source. "clip_people": for each clip, true only if the list given for it has every person its headline and text name. "chapter_people": for each chapter, true only if its list has every person the chapter names. When unsure, false. Answer JSON only: {"lines":[true],"bytes":[true],"clip_people":[true],"chapter_people":[true]}.',
    user: `Source\n${src.clips.map((c) => `Headline: ${c.title}\nText: ${c.text.replace(/\s+/g, ' ').slice(0, 1800)}`).join('\n')}\nTranscript: ${src.segments.map((s) => `[clip ${s.clip}] ${s.text}`).join(' ').slice(0, 7000)}\n\nLines:\n${tvLines(plan).map((l, i) => `${i}: ${l.text}`).join('\n')}\n\nQuotes:\n${bytes.map((b, i) => `${i}: ${b.speaker}: ${b.captions.map((c) => c.text).join(' ')}`).join('\n') || '(none)'}\n\nPeople by clip:\n${plan.clipPeople.map((p, i) => `${i}: ${p.join(', ') || '(nobody)'}`).join('\n')}\n\nPeople by chapter:\n${plan.chapters.map((c, i) => `${i}: ${c.say} → ${(c.people ?? []).join(', ') || '(nobody)'}`).join('\n')}`,
  }
}

/** The script after the check: the title and the opening must hold; any other part that does not is left out, and enough must remain. */
export function applyTvFacts(plan: TvPlan, raw: unknown): { plan: TvPlan | null; issues: string[] } {
  const v = obj(raw)
  const said = Array.isArray(v.lines) ? (v.lines as unknown[]) : null
  if (!said) return { plan: null, issues: ['the fact check did not answer'] }
  const lines = tvLines(plan)
  const bad = lines.filter((_, i) => said[i] !== true)
  const must = bad.filter((l) => l.of === 'must')
  if (must.length) return { plan: null, issues: must.map((l) => `"${l.text.slice(0, 80)}": says something the source does not`) }
  const out = (of: string, i: number) => bad.some((l) => l.of === of && l.i === i)
  const verdict = Array.isArray(v.bytes) ? (v.bytes as unknown[]) : []
  const of = (key: string, i: number) => Array.isArray(v[key]) && (v[key] as unknown[])[i] === true
  const clipPeopleSure = plan.clipPeopleSure.map((sure, i) => sure && of('clip_people', i))
  let k = 0
  const chapters = plan.chapters.map((c, i) => {
    const byte = c.byte && verdict[k++] === true ? c.byte : null
    const { board, share, ...rest } = c
    return { i, c: { ...rest, say: roundSpoken(c.say), people: of('chapter_people', i) ? c.people : null, byte, ...(board && !out('board', i) ? { board } : {}), ...(share && !out('share', i) ? { share } : {}) } as TvChapter }
  }).filter((x) => !out('chapter', x.i) && (x.c.byte || !introOnly(x.c.say))).map((x) => x.c)
  if (chapters.length < CHAPTERS_MIN) return { plan: null, issues: ['too few chapters the source supports'] }
  // A byte never closes the package: the narrator does.
  chapters[chapters.length - 1] = { ...chapters[chapters.length - 1], byte: null }
  const ticker = plan.ticker.filter((_, i) => !out('ticker', i))
  return { plan: { ...plan, clipPeopleSure, chapters, ticker: ticker.length ? ticker : [plan.chapters[0].line] }, issues: [] }
}

/** What the workflow sent, read safely; null when it is unusable. */
export function readTvSource(body: unknown): TvSource | null {
  const b = obj(body)
  const clips = (Array.isArray(b.clips) ? b.clips : []).slice(0, 3).map(obj).map((c) => ({ title: clean(c.title).slice(0, 200), text: typeof c.text === 'string' ? c.text.slice(0, 3000) : '' })).filter((c) => c.title)
  const maxChars = Math.round(Number(b.maxChars))
  if (!clips.length || !clips[0].text.trim() || !(maxChars >= 200)) return null
  const segments = (Array.isArray(b.segments) ? b.segments : []).slice(0, 140).flatMap((s, i) => {
    const r = obj(s)
    const [start, end, clip] = [Number(r.start), Number(r.end), Number(r.clip)]
    const text = clean(r.text).slice(0, 300)
    return Number.isFinite(start) && Number.isFinite(end) && end > start && text && Number.isInteger(clip) && clip >= 0 && clip < clips.length ? [{ i, clip, start, end, text }] : []
  })
  return { clips, segments, maxChars: Math.min(1000, maxChars), place: clean(b.place).slice(0, 40), politics: b.politics === true, note: clean(b.note).slice(0, 400) }
}
