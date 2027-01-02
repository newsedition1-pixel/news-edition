/**
 * The TV-style news package with a studio anchor (owner 2 Jan 2027, with his own "Bangladesh News Package" as the pattern: "news
 * package aise ya isse accha bnaao", "is news format me anchor k saath"): which story, which pictures, how long, in what order.
 * Pure helpers for ians/tv-package.mjs, unit-tested in tv.test.mjs. No paid call here.
 *
 * The one rule behind most of it: no picture is shown twice. What footage there is decides how long the package is
 * (charsFor); below MIN_CHARS the older format takes the slot.
 *
 * And no line about one person over the face of another (2 Jan 2027; the first trial runs showed Congress leaders while the narrator
 * told what the NDA claims). Nobody is recognised here, so a shot with a recognisable face is only used when the clip's own headline
 * and text name exactly one person and the line is about them (mayShow). Otherwise the line gets a shot without faces, or stands in
 * large type over colour (a "words" scene); with too many of those the slot is the older format's.
 */
import { sameStory, neverTell, isCrime, isPolitics } from './haryana.mjs'
import { score } from './pick.mjs'

/** Kanika reads 13.3 to 15.2 characters a second (sample of 2 Jan 2027). */
export const CHARS_S = 13.5
export const TITLE_S = 2.6
/** The closing question over pictures, about this long. */
const OUTRO_S = 5
/** Chapters that may stand in large type instead of pictures, and about how long one is. */
export const WORDS_MAX = 2
const WORDS_S = 8
/** At least this share of the package is moving pictures: footage, people speaking, the anchor. */
export const MOVING_MIN = 0.45
/** Silence around each narrator line (ians_tv.py GAP, before and after). */
export const PAD_S = 0.6
/** Fewer characters than this make no package of chapters. */
export const MIN_CHARS = 280
export const MAX_CHARS = 950
/** The upright version: Shorts, Instagram and Facebook. The quality check takes at most 100 s, Facebook Reels 90. */
export const TALL_MAX_S = 88
/** The wide version; X takes at most 140 s. */
export const WIDE_MAX_S = 136
/** A cut shorter than this is a flash. */
const SHOT_MIN_S = 1.2
export const GREETING = 'नमस्कार, आप देख रहे हैं न्यूज़ एडिशन।'
/** The greeting clip: how long it is, and its part without "नमस्कार" for the closing. */
export const GREETING_S = 3.12
const CLOSING = { start: 0.9, end: 3.08 }

const r2 = (n) => Math.round(n * 100) / 100
const total = (shots) => shots.reduce((s, x) => s + x.end - x.start, 0)
const textOf = (c) => `${c.title} ${c.text ?? ''}`

const UP = /(उत्तर प्रदेश|यूपी|लखनऊ|अयोध्या|योगी|अखिलेश|सपा|मायावती|बसपा|आजम|केशव|राजभर|वाराणसी|प्रयागराज|कानपुर|मेरठ|गोरखपुर)/

/** The mode of the anchor: every package has a new clip of her (the owner's choice of 2 Jan 2027), only 5:30 and 9:30 PM, always the ready greeting clip, or none. */
export function anchorMode(env = process.env) {
  const v = String(env.IANS_TV_ANCHOR ?? '').trim().toLowerCase()
  return ['all', 'two', 'fixed', 'off'].includes(v) ? v : 'all'
}

/** Whether the TV format is on: 'on' (default), 'check' (made and checked, nothing posted, the older format still goes out) or 'off'. */
export function tvMode(env = process.env) {
  const v = String(env.IANS_TV ?? '').trim().toLowerCase()
  return v === 'off' || v === 'check' ? v : 'on'
}

/**
 * Whether the people filmed around a story may be taken for the accused (haryana.mjs isCrime), so their faces are blurred. War and
 * military strikes are not such a story: "हमला" alone had Iran taken for one (2 Jan 2027). With any word of police or court in it, it stays one.
 */
const WAR = /सैन्य|मिसाइल|एयर ?स्ट्राइक|हवाई हमल|युद्ध|ड्रोन हमल|परमाणु|सीज़?फ़?फायर|(?:ईरान|इजरायल|इज़रायल|इजराइल|अमेरिका|यूक्रेन|रूस|गाजा|गाज़ा|लेबनान|यमन|सीरिया|पेंटागन|व्हाइट हाउस)[^।\n]{0,40}हमल/
const POLICE = /पुलिस|गिरफ्तार|फायरिंग|बदमाश|गैंग|लूट|चोरी|ठगी|साइबर|तस्कर|एनकाउंटर|मुठभेड़|हत्या|मर्डर|आरोपी|फरार|मारपीट|अवैध|जब्त|छापे|छापा|एसपी|थाना|\bFIR\b/
export const needsBlur = (clip) => isCrime(clip) && !(WAR.test(textOf(clip)) && !POLICE.test(textOf(clip)))

/** At most n of a list, spread over its whole length. */
export const evenly = (list, n) => (list.length <= n ? list : Array.from({ length: n }, (_, i) => list[Math.floor((i * list.length) / n)]))

/** The shots without the stretches taken[k] = [[from, to], ...] of clip k (a speaker's own words on screen); pieces under min seconds are dropped. */
export function withoutTaken(pool, taken, min = SHOT_MIN_S) {
  return pool.flatMap((s) => {
    let parts = [[s.start, s.end]]
    for (const [a, b] of taken[s.of] ?? []) parts = parts.flatMap(([x, y]) => (b <= x || a >= y ? [[x, y]] : [[x, Math.min(y, a - 0.1)], [Math.max(x, b + 0.1), y]]))
    return parts.filter(([x, y]) => y - x >= min).map(([x, y]) => ({ ...s, start: r2(x), end: r2(y) }))
  })
}

/**
 * The stretches of film a finished plan shows with people that can be recognised: [{ clip, start, end, speaker }], each once. What lies
 * behind letters is soft already. put(i, file) gives the plan a stretch's blurred film, which begins at 0.
 */
export function shownFilm(tv, clips) {
  const list = []
  for (const s of tv.scenes) for (const x of [...(s.shots ?? []), ...(s.type === 'byte' || s.type === 'quote' ? [s] : [])]) {
    if (!clips.includes(x.clip)) continue
    const old = list.find((o) => o.clip === x.clip && o.start === x.start && o.end === x.end && o.speaker === (x === s))
    if (old) old.at.push(x)
    else list.push({ clip: x.clip, start: x.start, end: x.end, speaker: x === s, at: [x] })
  }
  return { list, put: (i, file) => { for (const x of list[i].at) Object.assign(x, { clip: file, end: r2(x.end - x.start), start: 0 }) } }
}

/** Minutes of the run after which each step is not begun any more, so the older format still has its time (the run ends after 45). */
export const TIME = { second: 8, pay: 13, draw: 20, send: 27 }

const ROOT = (w) => w.replace(/(ियों|ियां|ियाँ|ों|ें|ीं|ाओं|ाएं|ा|ी|े|ि|ु|ू|ो)$/u, '')
/** Words every political or crime headline has: they alone never make two clips one story. */
const COMMON = new Set(['कांग्रेस', 'भाजप', 'बीजेप', 'सप', 'बसप', 'एनडीए', 'सांसद', 'मंत्र', 'सरकार', 'मोद', 'निशान', 'हमल', 'नेत', 'बयान', 'बोल', 'दाव', 'कह', 'यूप', 'उत्तर', 'प्रदेश', 'दिल्ल', 'लेकर', 'बाइट', 'byte', 'पुलिस', 'मुख्यमंत्र', 'चुनाव', 'तंज', 'सवाल', 'आरोप', 'सिंह', 'यादव', 'दौर', 'बड़', 'नह', 'कर', 'उन्ह', 'हुए', 'कहन', 'साथ', 'हमार', 'अपन'])
const roots = (t) => new Set(String(t).toLowerCase().replace(/[^\p{L}\p{M}\p{N}\s]/gu, ' ').split(/\s+/).filter((w) => w.length >= 2).map(ROOT).filter((w) => w.length >= 2))
/**
 * Two clips on one matter though their headlines share few words ("सपा का कांग्रेस को 44 सीटों का ऑफर" and "सीट शेयरिंग पर सपा-कांग्रेस
 * में बढ़ी लड़ाई"): at least four word roots of each headline are in the other clip, two of them words of the matter itself; for one of the two headlines is enough. The
 * script's writer still says which clips belong (tvPlan.ts `clips`), and only those are shown.
 */
export function sameMatter(a, b) {
  const shared = (x, y) => { const w = roots(`${y.title} ${String(y.text ?? '').slice(0, 900)}`); return [...roots(x.title)].filter((r) => w.has(r) && !/^(पर|का|की|के|को|में|से|ने|और|तो|है|हैं|न|एक|यह|इस|भी|हो|ह|क|म|स)$/.test(r)) }
  const ok = (l) => l.length >= 4 && l.filter((r) => !COMMON.has(r)).length >= 2
  return ok(shared(a, b)) || ok(shared(b, a))
}

/** The clips of one event, the main one first, at most three. */
export function groupOf(main, pool, most = 3) {
  const more = pool.filter((c) => c.name !== main.name && !neverTell(c) && (sameStory(c.title, textOf(main)) || sameStory(main.title, textOf(c)) || sameMatter(main, c)))
  return [main, ...more.slice(0, most - 1)]
}

/**
 * Stories for the pair and roundup slots, best first: UP before the rest (at night only UP), then those with the most clips (more
 * voices, more pictures), then the newer. told = titles and descriptions of packages already on the channel. Crime only with `blur`.
 */
export function tvStories(clips, { kind, told = [], now = Date.now(), blur = false }) {
  const good = clips
    .filter((c) => c.at && !neverTell(c) && (blur || !needsBlur(c)) && String(c.text ?? '').trim().length >= 120)
    .filter((c) => kind !== 'roundup' || UP.test(textOf(c)))
    .filter((c) => !told.some((t) => sameStory(c.title, t)))
  const out = []
  const used = new Set()
  const rank = (c) => score(c, now) + 90 * (groupOf(c, good).length - 1)
  for (const c of [...good].sort((a, b) => rank(b) - rank(a))) {
    if (used.has(c.name)) continue
    const group = groupOf(c, good.filter((x) => !used.has(x.name)))
    for (const x of group) used.add(x.name)
    out.push({ clips: group, place: '', politics: isPolitics(c), crime: group.some(needsBlur) })
  }
  return out
}

/** What more footage of a story is searched by: its headline's first names and nouns. */
export function searchWords(title) {
  const words = String(title).replace(/[^\p{L}\p{M}\p{N}\s-]/gu, ' ').split(/\s+/).filter((w) => w.length >= 3 && !/^(पर|और|को|का|की|के|में|से|ने|है|हैं|तो|भी|नहीं|यह|एक|कहा|बोले|लेकर|बाद|साथ|लिए|सरकार|मामला|मामले|बड़ा|बड़ी)$/.test(w))
  return [words.slice(0, 2).join(' '), words.slice(0, 3).join(' ')].filter((q, i, a) => q.includes(' ') && a.indexOf(q) === i)
}

/**
 * How many narrator characters these pictures carry without one being shown twice. seconds = usable footage of all clips,
 * voices = about how much of it will be somebody speaking, anchor = the opening needs no footage. Title and question can do without.
 */
export function charsFor(seconds, { voices = 0, anchor = true } = {}) {
  const s = seconds + WORDS_MAX * WORDS_S - Math.min(voices, seconds) - 4 * PAD_S
  return Math.min(MAX_CHARS, Math.max(0, Math.floor(s * CHARS_S)) + (anchor ? 120 : 0))
}

/** A line that only leads to somebody's own voice ("… इमरान मसूद ने ये कहा।"). Kept in step with tvPlan.ts. */
export const introOnly = (say) => /(ये|यह|इस तरह|क्या(?: कुछ)?) (?:कहा|बोले|बोलीं|बताया)\s*[।:]?$|सुनिए\s*[।:]?$|सुनते हैं\s*[।:]?$/.test(say.trim())

/** Parts of names many people share: they alone do not say who is meant. */
const SHARED_NAME = /^(सिंह|यादव|कुमार|शर्मा|वर्मा|गुप्ता|मिश्रा|मिश्र|पांडेय|पाण्डेय|तिवारी|पटेल|खान|अहमद|अली|गांधी|मौर्य|मौर्या|पाल|राय|प्रसाद|चौधरी|पाठक|देवी|रानी|राजभर|गौतम|सैनी|हुड्डा|चौटाला|राम|लाल|मोहन|अब्बास|हुसैन|मोहम्मद|मुहम्मद|डॉ|श्री|श्रीमती)$/
const plainText = (t) => ` ${String(t ?? '').normalize('NFC').replace(/़/g, '').replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ').trim()} `
/** Whether a text names this person: the whole name, or a part of it that is theirs alone. */
export function names(text, person) {
  const t = plainText(text)
  const n = plainText(person).trim()
  return !!n && (t.includes(` ${n} `) || n.split(' ').some((w) => w.length >= 3 && !SHARED_NAME.test(w) && t.includes(` ${w} `)))
}
const TITLE_WORD = /^(सैयद|सय्यद|मौलाना|मुफ्ती|डॉ|डॉक्टर|श्री|श्रीमती|सुश्री|पंडित|स्वामी|सरदार|कैप्टन|प्रो|प्रोफेसर|सर|जी)$/
/**
 * Whether two written names are one person: every word of the shorter one stands in the longer one ("योगी" and "योगी आदित्यनाथ"), and it is
 * more than a surname many share. One word in common is not enough: on 2 Jan 2027 a test showed सैफ अब्बास नकवी under "क्या बोले यासूब अब्बास".
 */
export function samePerson(a, b) {
  const [x, y] = [a, b].map((n) => plainText(n).trim().split(' ').filter((w) => w && !TITLE_WORD.test(w))).sort((m, n) => m.length - n.length)
  return x.length > 0 && x.every((w) => y.includes(w)) && x.some((w) => w.length >= 3 && !SHARED_NAME.test(w))
}
const PARTIES = [/कांग्रेस|congress/i, /बीजेपी|भाजपा|bjp|एनडीए|nda/i, /समाजवादी|सपा(?![\p{L}\p{M}])/u, /बसपा|बहुजन समाज/, /आम आदमी|आप पार्टी/, /तृणमूल|टीएमसी/, /जेडीयू|जदयू/, /राजद|आरजेडी/, /इनेलो|जजपा/, /रालोद|आरएलडी/, /इंडिया गठबंधन|इंडी/]
export const parties = (text) => PARTIES.filter((re) => re.test(String(text ?? ''))).length

/**
 * Whose face a clip shows, as far as its own headline and text say: one name, '' when they name nobody, null when nobody can be sure
 * (several people and no single speaker, several speakers listed, or the list was not confirmed). listed = the people the script's writer found in
 * them, sure = the second check's word that the list is complete.
 */
export function clipPerson(clip, listed, sure) {
  const text = textOf(clip)
  const people = [...new Set((listed ?? []).map((n) => String(n).trim()).filter(Boolean))]
  if (sure !== true || people.some((n) => !names(text, n))) return null
  const speakers = [...text.matchAll(/(?:\bbytes?|बाइट)\s*[:\-–]\s*([^\n)]*)/gi)].map((m) => m[1])
  if (speakers.length > 1) return null
  if (people.length <= 1) return people[0] ?? ''
  // A statement about others: the one speaker the clip lists, when its headline names them too.
  const one = speakers.length ? people.filter((n) => plainText(speakers[0]).includes(plainText(n))) : []
  return one.length === 1 && names(clip.title, one[0]) ? one[0] : null
}

/** Which uncut stretch of a clip a moment lies in; null when its cuts are not known. */
export const takeOf = (cuts, at) => (Array.isArray(cuts) ? cuts.filter((t) => t <= at + 0.05).length : null)
/**
 * The speaker just before or after their own words: the same uncut stretch of the same clip as the byte that follows, within 15 seconds of it,
 * under a line that names only them. Whoever is heard there under their name is the one seen here.
 */
const leadsIn = (shot, { byte, people }) => !!byte && !!people?.length && people.every((n) => samePerson(n, byte.name)) && shot.of === byte.clip
  && Number.isInteger(shot.take) && shot.take === byte.take && shot.end > byte.start - 15 && shot.start < byte.end + 15

/**
 * Whether a shot may stand under a chapter. shot.face: somebody in it can be recognised (not known = yes); who = clipPerson of its clip.
 * chapter.people = everybody the chapter names, null when that is not sure (then no faces). politics: then a face nobody named is never neutral.
 */
export function mayShow(shot, who, chapter, politics) {
  if (shot.face === false) return true
  if (leadsIn(shot, chapter)) return true
  if (who === null || who === undefined || !chapter.people) return false
  const words = `${chapter.say} ${chapter.line} ${chapter.byte?.name ?? ''}`
  if (who === '') return !politics && !chapter.people.length && !parties(words)
  return chapter.people.length > 0 && chapter.people.every((n) => samePerson(n, who)) && names(words, who)
}

/**
 * Leaves out chapters until the whole is short enough: first a middle one with nothing but the narrator, then the last of the others.
 * Never the opening or the end, never below three. Returns the indexes kept, or null.
 */
export function fitChapters(chapters, voices, { outro = OUTRO_S, opening = 'new', max = WIDE_MAX_S } = {}) {
  let keep = chapters.map((_, i) => i)
  while (wideSeconds(keep.map((i) => chapters[i]), keep.map((i) => voices[i]), outro, opening) > max) {
    keep = withoutOne(chapters, keep)
    if (!keep) return null
  }
  return keep
}
function withoutOne(chapters, keep, among = null) {
  if (keep.length <= 3) return null
  const middle = keep.slice(1, -1).filter((i) => !among || among.includes(i))
  const plain = middle.filter((i) => !chapters[i].byte && !chapters[i].board && !chapters[i].share)
  const out = plain.at(-1) ?? (among ? middle.filter((i) => chapters[i].board && !chapters[i].byte).at(-1) : middle.filter((i) => !chapters[i].share).at(-1) ?? middle.at(-1))
  return out === undefined ? null : keep.filter((i) => i !== out)
}

const byteS = (c) => (c.byte ? c.byte.end - c.byte.start : 0)
const openingS = (voice, opening) => (opening === 'new' ? voice : voice + PAD_S + (opening === 'fixed' ? GREETING_S : 0))
const frameS = (opening) => TITLE_S + (opening === 'off' ? 0 : CLOSING.end - CLOSING.start) + 2.6
/** Length of the wide version: outro = the closing question with its silence. */
export const wideSeconds = (chapters, voices, outro, opening) => frameS(opening) + outro + chapters.reduce((s, c, i) => s + (i ? voices[i] + PAD_S : openingS(voices[0], opening)) + byteS(c), 0)

/**
 * Which chapters the upright version leaves out so that it stays within TALL_MAX_S: a board first, then a middle chapter of the
 * narrator alone, then the last chapter with a voice; at least the opening, one chapter and the end stay. null = still too long.
 */
export function tallSkips(chapters, voices, outro, opening, max = TALL_MAX_S) {
  const skip = new Set()
  const left = () => chapters.map((_, i) => i).filter((i) => !skip.has(i))
  const long = () => wideSeconds(left().map((i) => chapters[i]), left().map((i) => voices[i]), outro, opening)
  while (long() > max) {
    const middle = left().slice(1, -1)
    if (middle.length <= 1) return null
    const out = middle.filter((i) => chapters[i].board && !chapters[i].byte).at(-1)
      ?? middle.filter((i) => !chapters[i].byte && !chapters[i].share).at(-1)
      ?? middle.filter((i) => chapters[i].byte).at(-1) ?? middle.at(-1)
    skip.add(out)
  }
  return skip
}

/**
 * Pictures for one scene: shots taken out of the pool (each only once), exactly `need` seconds long, the last one never a flash.
 * A chapter takes the pictures of the clip it speaks about first (`from`). Empty when the pool is too small.
 */
export function takeShots(pool, need, from = null, ok = () => true) {
  const order = [...pool.filter((s) => from !== null && s.of === from), ...pool.filter((s) => from === null || s.of !== from)]
  const mine = []
  for (const s of order.filter(ok)) {
    if (total(mine) >= need) break
    mine.push(s)
    pool.splice(pool.indexOf(s), 1)
  }
  if (total(mine) < need - 0.05) { pool.unshift(...mine); return [] }
  const out = mine.map(({ clip, start, end, focus }) => ({ clip, start, end, ...(focus ? { focus } : {}) }))
  let over = total(out) - need - 0.04
  const last = out.at(-1)
  const cut = Math.min(Math.max(0, over), Math.max(0, last.end - last.start - SHOT_MIN_S))
  last.end = r2(last.end - cut)
  over -= cut
  // The rest comes off the longest of the others, so the last picture is long enough to be seen.
  const longest = [...out.slice(0, -1)].sort((a, b) => b.end - b.start - a.end + a.start)[0]
  if (over > 0.01 && longest && longest.end - longest.start - over >= SHOT_MIN_S) longest.end = r2(longest.end - over)
  return out
}

/** When each thing is said, as seconds into the line: the place of its first mention, by characters. */
export const saidAt = (say, what, seconds) => { const k = say.indexOf(what); return k < 0 ? null : r2((k / Math.max(1, say.length)) * seconds) }

/** Each point of a board when the narrator reaches its words: the longest word of it found in the line, else evenly spread. */
export function boardTimes(points, say, seconds) {
  let last = 0
  return points.map((p, i) => {
    const words = p.text.split(/[^\p{L}\p{M}\p{N}]+/u).filter((w) => w.length >= 4 || /\d/.test(w)).sort((a, b) => b.length - a.length)
    const found = words.map((w) => saidAt(say, w, seconds)).find((t) => t !== null && t >= last)
    const at = i === 0 ? 0 : Math.min(Math.max(found ?? (seconds * i) / points.length, last + 0.6), Math.max(last, seconds - 0.8))
    last = at
    return { ...p, at: r2(at) }
  })
}

/**
 * How a person who speaks is shown. view = { w, h, panel, framed, crop }: the size of the clip, where the speaker sits when the clip
 * shows them in a window or upright between bars (ians_shots.py), the close frame of their face (ians_face.py).
 */
export function byteScene(byte, file, view) {
  const base = { clip: file, start: byte.start, end: byte.end, tag: byte.post || 'बयान', line: byte.name, captions: byte.captions }
  const window = (box) => {
    const [x, y, w, h] = box
    // The window is square: it is filled by the clip's shorter side, and closer only when the speaker's own window in the clip is smaller.
    const side = Math.min(view.w, view.h)
    const zoom = w >= 1 && h >= 1 ? 1 : Math.min(2.2, 1.15 * Math.max(side / (w * view.w), side / (h * view.h)))
    const face = view.crop && w >= 1 && h >= 1 ? [view.crop[0] + view.crop[2] / 2, view.crop[1] + view.crop[3] / 2] : [x + w / 2, y + h * (view.h > view.w ? 0.34 : 0.4)]
    return { type: 'quote', ...base, focus: face.map(r2), zoom: r2(Math.max(1, zoom)) }
  }
  if (view.panel) return [window(view.panel)]
  const close = view.crop ? { focus: [r2(view.crop[0] + view.crop[2] / 2), r2(view.crop[1] + view.crop[3] / 2)], zoom: r2(Math.min(1.5, Math.max(1, 0.95 / view.crop[3]))) } : {}
  // An upright clip fills an upright screen, but on a wide one only its middle would show.
  if (view.h > view.w) return [{ ...window([0, 0, 1, 1]), wide_only: true }, { type: 'byte', ...base, ...close, tall_only: true }]
  return [{ type: 'byte', ...base, ...close }]
}

const short = (s, n) => (s.length <= n ? s : `${s.slice(0, n).replace(/\s+\S*$/, '')}…`)

/**
 * The plan ians_tv.py draws, wide and upright from the same one. chapters[i] with voices[i] = { file, seconds }; outro = { text, file,
 * seconds }; opening = { kind: 'new' | 'fixed' | 'off', video, seconds }; pool = usable shots { clip, of, start, end, face }; who[k] =
 * clipPerson of clip k; views[i] = byteScene's view of chapter i's speaker with its file.
 * Returns { tv, words: the chapters in large type, moving: the share of moving pictures }, or null.
 */
export function tvScenes({ plan, voices, outro, opening, greeting, pool, who = [], politics = true, views = [], date }) {
  const secs = voices.map((v) => v.seconds)
  const outS = outro.seconds + PAD_S
  const skip = tallSkips(plan.chapters, secs, outS, opening.kind)
  if (!skip) return null
  const left = [...pool]
  const scenes = []
  const words = []
  const still = []
  let moving = 0
  const add = (s, i) => scenes.push({ ...s, ...(skip.has(i) ? { wide_only: true } : {}) })
  const shots = (need, from, chapter) => { const s = takeShots(left, need, from, (x) => mayShow(x, who[x.of], chapter, politics)); if (s.length) moving += need; return s }
  // Colour behind the letters may come from any shot, a used one too: nothing in it can be recognised.
  let turn = 0
  const colour = (need) => { const order = [...pool.slice(turn), ...pool.slice(0, turn)]; turn = pool.length ? (turn + 3) % pool.length : 0; return takeShots(order, Math.min(need, total(order))) }
  // The title and the question are about the whole story: a face only when everybody in it is the same one person.
  const whole = { say: `${plan.title} ${plan.chapters[0].say}`, line: outro.question, people: plan.chapters.some((c) => !c.people) ? null : [...new Set(plan.chapters.flatMap((c) => c.people))] }

  const first = shots(TITLE_S, 0, whole)
  scenes.push({ type: 'title', dur: TITLE_S, ...(first.length ? { shots: first } : { soft: colour(TITLE_S) }) })
  plan.chapters.forEach((c, i) => {
    const tag = c.tag || 'बड़ी ख़बर'
    if (i === 0 && opening.kind !== 'off') {
      moving += opening.kind === 'new' ? secs[0] : GREETING_S
      if (opening.kind === 'new') return add({ type: 'anchor', video: opening.video, tag, line: c.line, text: `${GREETING} ${c.say}`, focus: [0.5, 0.5] }, i)
      add({ type: 'anchor', video: greeting, end: GREETING_S, tag: 'न्यूज़ एडिशन', line: short(plan.title, 38), text: GREETING, focus: [0.5, 0.5] }, i)
    }
    const line = { voice: voices[i].file, text: c.say }
    const of = c.byte ? c.byte.clip : null
    const need = secs[i] + PAD_S
    if (c.share) {
      const at = { part: saidAt(c.say, String(c.share.part), secs[i]) ?? 1, ...(c.share.inner ? { inner: saidAt(c.say, String(c.share.inner), secs[i]) ?? r2(secs[i] / 2) } : {}) }
      add({ type: 'share', ...line, kicker: tag, title: c.share.title, whole: c.share.whole, part: c.share.part, ...(c.share.inner ? { inner: c.share.inner } : {}), labels: c.share.labels, at }, i)
    } else {
      const mine = shots(need, of, c)
      if (!mine.length) still.push(i)
      const picture = mine.length ? { shots: mine } : { soft: colour(need) }
      if (c.board) add({ type: 'board', ...line, kicker: tag, title: c.board.title, points: boardTimes(c.board.points, c.say, secs[i]), ...picture }, i)
      else if (mine.length) add({ type: 'vo', ...line, tag, line: c.line, ...picture }, i)
      else { words.push(i); add({ type: 'words', ...line, kicker: tag, line: c.line, ...picture }, i) }
    }
    if (c.byte) { moving += byteS(c); for (const s of byteScene(c.byte, views[i].file, views[i])) add(s, i) }
  })
  const last = shots(outS, null, whole)
  scenes.push(last.length ? { type: 'vo', voice: outro.file, text: outro.text, tag: 'आपकी राय', line: short(outro.question, 44), shots: last } : { type: 'words', voice: outro.file, text: outro.text, kicker: 'आपकी राय', line: short(plan.title, 38), soft: colour(outS) })
  if (opening.kind !== 'off') { moving += CLOSING.end - CLOSING.start; scenes.push({ type: 'anchor', video: greeting, ...CLOSING, tag: 'न्यूज़ एडिशन', line: 'आप देख रहे हैं न्यूज़ एडिशन', text: 'आप देख रहे हैं न्यूज़ एडिशन।', zoom: 1.18, focus: [0.5, 0.3] }) }
  scenes.push({ type: 'end', dur: 2.6 })
  // A scene for one screen only keeps that when its chapter is left out upright.
  const clean = scenes.filter((s) => !(s.wide_only && s.tall_only))
  return { tv: { title: plan.title, kicker: 'बड़ी ख़बर', topic: plan.topic, date, ticker: plan.ticker, scenes: clean }, words, still, moving: r2(moving / wideSeconds(plan.chapters, secs, outS, opening.kind)) }
}

/**
 * The whole package: chapters left out first for length, then, while too many lines have no picture that is surely right, one of
 * those, or a screen of points without pictures. views is keyed by the chapter's place in the script. Returns { tv, keep, words, moving } or { why }.
 */
export function buildTv({ plan, voices, outro, opening, views, ...rest }) {
  let keep = fitChapters(plan.chapters, voices.map((v) => v.seconds), { outro: outro.seconds + PAD_S, opening: opening.kind })
  while (keep) {
    const at = keep
    const r = tvScenes({ plan: { ...plan, chapters: at.map((i) => plan.chapters[i]) }, voices: at.map((i) => voices[i]), views: at.map((i) => views[i]), outro, opening, ...rest })
    if (!r) return { why: 'the upright version stays too long' }
    const words = r.words.map((i) => at[i])
    if (words.length <= WORDS_MAX && r.moving >= MOVING_MIN) return { tv: r.tv, keep: at, words, moving: r.moving }
    keep = withoutOne(plan.chapters, at, r.still.map((i) => at[i]))
    if (!keep) return { why: `too few pictures that surely show who a line is about: ${words.length} chapters in large type, ${Math.round(r.moving * 100)}% moving pictures` }
  }
  return { why: 'the package stays too long' }
}

/** Every moving picture of a plan, to prove that none is used twice: [clip, start, end]. */
export const usedShots = (tv) => tv.scenes.flatMap((s) => (s.shots ?? []).map((x) => [x.clip, x.start, x.end]))

const MONTHS = ['जनवरी', 'फ़रवरी', 'मार्च', 'अप्रैल', 'मई', 'जून', 'जुलाई', 'अगस्त', 'सितंबर', 'अक्टूबर', 'नवंबर', 'दिसंबर']
export const hindiDate = (now = Date.now()) => { const d = new Date(now + 330 * 60_000); return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}` }

/** The words that go out with the package. No agency name, no line about how it was made. */
export function tvTexts(plan, { kind, refs, pkgLine = '' }) {
  const head = `${plan.title.replace(/\s*[:：]\s*/, ': ')}: ${plan.chapters[0].line}`
  const tags = kind === 'haryana' ? '#NewsEdition #HaryanaNews #HindiNews' : kind === 'roundup' ? '#NewsEdition #HindiNews #UttarPradesh #UPPolitics' : '#NewsEdition #HindiNews'
  const said = plan.chapters.map((c) => c.say)
  return {
    headline: head,
    title: `${short(head, 91)} #Shorts`,
    description: `${head}\n\n${said.join('\n\n')}\n\n${plan.outro} कमेंट में बताइए और रोज़ की ताज़ा ख़बरों के लिए News Edition को सब्सक्राइब करें।\n\nताज़ा ख़बरें: newsedition.in\n\n${tags} #Shorts\n\n${[pkgLine, ...refs].filter(Boolean).join('\n')}`.slice(0, 4900),
    caption: `${head}\n\n${said.slice(0, 2).join('\n\n')}\n\n${plan.outro} कमेंट में बताइए।\n\n${tags}`.slice(0, 2000),
  }
}
