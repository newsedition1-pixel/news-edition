/**
 * The TV-style news package with a studio anchor (owner 2 Jan 2027, with his own "Bangladesh News Package" as the pattern: "news
 * package aise ya isse accha bnaao", "is news format me anchor k saath"): which story, which pictures, how long, in what order.
 * Pure helpers for ians/tv-package.mjs, unit-tested in tv.test.mjs. No paid call here.
 *
 * The one rule behind most of it: no picture is shown twice. What footage there is decides how long the package is
 * (charsFor); a chapter without pictures of its own is left out (fitChapters); below MIN_CHARS the older format takes the slot.
 */
import { sameStory, neverTell, isCrime, isPolitics } from './haryana.mjs'
import { score } from './pick.mjs'

/** Kanika reads 13.3 to 15.2 characters a second (sample of 2 Jan 2027). */
export const CHARS_S = 13.5
export const TITLE_S = 2.6
/** The closing question over pictures, about this long. */
const OUTRO_S = 5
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
    .filter((c) => c.at && !neverTell(c) && (blur || !isCrime(c)) && String(c.text ?? '').trim().length >= 120)
    .filter((c) => kind !== 'roundup' || UP.test(textOf(c)))
    .filter((c) => !told.some((t) => sameStory(c.title, t)))
  const out = []
  const used = new Set()
  const rank = (c) => score(c, now) + 90 * (groupOf(c, good).length - 1)
  for (const c of [...good].sort((a, b) => rank(b) - rank(a))) {
    if (used.has(c.name)) continue
    const group = groupOf(c, good.filter((x) => !used.has(x.name)))
    for (const x of group) used.add(x.name)
    out.push({ clips: group, place: '', politics: isPolitics(c), crime: isCrime(c) })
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
 * voices = about how much of it will be somebody speaking, anchor = the opening needs no footage.
 */
export function charsFor(seconds, { voices = 0, anchor = true } = {}) {
  const s = seconds - voices - TITLE_S - OUTRO_S - 4 * PAD_S
  return Math.min(MAX_CHARS, Math.max(0, Math.floor(s * CHARS_S)) + (anchor ? 120 : 0))
}

/** A line that only leads to somebody's own voice ("… इमरान मसूद ने ये कहा।"). Kept in step with tvPlan.ts. */
export const introOnly = (say) => /(ये|यह|इस तरह|क्या(?: कुछ)?) (?:कहा|बोले|बोलीं|बताया)\s*[।:]?$|सुनिए\s*[।:]?$|सुनते हैं\s*[।:]?$/.test(say.trim())

/** The anchor or the ready clip opens; only then the first chapter needs no pictures. opening: 'new' | 'fixed' | 'off'. */
const needsPictures = (chapter, i, opening) => !(i === 0 && opening === 'new') && !chapter.share

/** Seconds of pictures each chapter needs, 0 when it brings its own. voices = seconds of each chapter's line. */
export const pictureNeeds = (chapters, voices, opening) => chapters.map((c, i) => (needsPictures(c, i, opening) ? voices[i] + PAD_S : 0))

/**
 * Leaves out chapters until the pictures are enough and the whole is short enough: first a middle one with nothing but the narrator,
 * then the last of the others. Never the opening or the end, never below three. Returns the indexes kept, or null.
 */
export function fitChapters(chapters, voices, { footage, outro = OUTRO_S, opening = 'new', max = WIDE_MAX_S }) {
  let keep = chapters.map((_, i) => i)
  const pick = (list) => list.map((i) => chapters[i])
  const secs = (list) => list.map((i) => voices[i])
  const fits = () => pictureNeeds(pick(keep), secs(keep), opening).reduce((a, b) => a + b, 0) + TITLE_S + outro <= footage && wideSeconds(pick(keep), secs(keep), outro, opening) <= max
  while (!fits()) {
    if (keep.length <= 3) return null
    const middle = keep.slice(1, -1)
    const plain = middle.filter((i) => !chapters[i].byte && !chapters[i].board && !chapters[i].share)
    const out = plain.at(-1) ?? middle.filter((i) => !chapters[i].share).at(-1) ?? middle.at(-1)
    keep = keep.filter((i) => i !== out)
  }
  return keep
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
export function takeShots(pool, need, from = null) {
  const order = [...pool.filter((s) => from !== null && s.of === from), ...pool.filter((s) => from === null || s.of !== from)]
  const mine = []
  for (const s of order) {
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
    const zoom = Math.min(2.2, 1.15 * Math.max(1 / h, view.h / (view.w * w)))
    return { type: 'quote', ...base, focus: [r2(x + w / 2), r2(y + h * 0.4)], zoom: r2(Math.max(1, zoom)) }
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
 * seconds }; opening = { kind: 'new' | 'fixed' | 'off', video, seconds }; pool = usable shots { clip, of, start, end }; views[i] =
 * byteScene's view of chapter i's speaker with its file. Returns null when the pictures run out after all.
 */
export function tvScenes({ plan, voices, outro, opening, greeting, pool, views = [], date }) {
  const secs = voices.map((v) => v.seconds)
  const outS = outro.seconds + PAD_S
  const skip = tallSkips(plan.chapters, secs, outS, opening.kind)
  if (!skip) return null
  const left = [...pool]
  const scenes = []
  const add = (s, i) => scenes.push({ ...s, ...(skip.has(i) ? { wide_only: true } : {}) })
  let dry = false
  const pictures = (need, from) => { const s = takeShots(left, need, from); if (!s.length) dry = true; return s }

  scenes.push({ type: 'title', dur: TITLE_S, shots: pictures(TITLE_S, 0) })
  plan.chapters.forEach((c, i) => {
    const tag = c.tag || 'बड़ी ख़बर'
    if (i === 0 && opening.kind !== 'off') {
      if (opening.kind === 'new') return add({ type: 'anchor', video: opening.video, tag, line: c.line, text: `${GREETING} ${c.say}`, focus: [0.5, 0.5] }, i)
      add({ type: 'anchor', video: greeting, end: GREETING_S, tag: 'न्यूज़ एडिशन', line: short(plan.title, 38), text: GREETING, focus: [0.5, 0.5] }, i)
    }
    const line = { voice: voices[i].file, text: c.say }
    const of = c.byte ? c.byte.clip : null
    if (c.share) {
      const at = { part: saidAt(c.say, String(c.share.part), secs[i]) ?? 1, ...(c.share.inner ? { inner: saidAt(c.say, String(c.share.inner), secs[i]) ?? r2(secs[i] / 2) } : {}) }
      add({ type: 'share', ...line, kicker: tag, title: c.share.title, whole: c.share.whole, part: c.share.part, ...(c.share.inner ? { inner: c.share.inner } : {}), labels: c.share.labels, at }, i)
    } else if (c.board) add({ type: 'board', ...line, kicker: tag, title: c.board.title, points: boardTimes(c.board.points, c.say, secs[i]), shots: pictures(secs[i] + PAD_S, of) }, i)
    else add({ type: 'vo', ...line, tag, line: c.line, shots: pictures(secs[i] + PAD_S, of) }, i)
    if (c.byte) for (const s of byteScene(c.byte, views[i].file, views[i])) add(s, i)
  })
  scenes.push({ type: 'vo', voice: outro.file, text: outro.text, tag: 'आपकी राय', line: short(outro.question, 44), shots: pictures(outS, null) })
  if (opening.kind !== 'off') scenes.push({ type: 'anchor', video: greeting, ...CLOSING, tag: 'न्यूज़ एडिशन', line: 'आप देख रहे हैं न्यूज़ एडिशन', text: 'आप देख रहे हैं न्यूज़ एडिशन।', zoom: 1.18, focus: [0.5, 0.3] })
  scenes.push({ type: 'end', dur: 2.6 })
  // A scene for one screen only keeps that when its chapter is left out upright.
  const clean = scenes.filter((s) => !(s.wide_only && s.tall_only))
  return dry ? null : { title: plan.title, kicker: 'बड़ी ख़बर', topic: plan.topic, date, ticker: plan.ticker, scenes: clean }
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
