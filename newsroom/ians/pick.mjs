/**
 * Picking IANS video wire clips automatically (owner 30 Dec 2026: "unhone haan kr diya hai .. tum kro automatic", after IANS
 * gave NewsEdition video access and permission to post). Pure helpers for ians/auto.mjs, unit-tested in pick.test.mjs.
 * The list answer's exact shape is not documented, so items are read loosely: every string inside an item is looked at.
 */
import { createHash } from 'node:crypto'

export const CLIP_HOST = 'https://d2lnbwhcsmj8tp.cloudfront.net/'

/** Every string leaf of a JSON value, with the key it sits under. */
export function leaves(value, key = '', out = []) {
  if (typeof value === 'string') out.push([key, value])
  else if (Array.isArray(value)) value.forEach((v) => leaves(v, key, out))
  else if (value && typeof value === 'object') for (const [k, v] of Object.entries(value)) leaves(v, k, out)
  return out
}

/** The items of a list answer: results, data, items, hits (also hits.hits with _source), or the answer itself if it is a list. */
export function listItems(j) {
  if (Array.isArray(j)) return j
  if (!j || typeof j !== 'object') return []
  for (const k of ['results', 'data', 'items', 'videos', 'list']) {
    if (Array.isArray(j[k])) return j[k]
    if (j[k] && typeof j[k] === 'object') { const inner = listItems(j[k]); if (inner.length) return inner }
  }
  if (j.hits) return (Array.isArray(j.hits) ? j.hits : j.hits.hits ?? []).map((h) => h?._source ?? h)
  return []
}

const DEV = /[\u0900-\u097F]/
const TITLE_KEYS = ['title', 'headline', 'name', 'heading', 'video_title', 'title_hindi', 'hindi_title']
const TEXT_KEYS = ['description', 'content', 'body', 'summary', 'caption', 'text', 'story', 'short_description']

/** A time from the IANS list. IANS writes Indian times without a zone (30 Dec 2026: the newest clip read as 7 hours old,
 * exactly 5 h 30 min too old), so a date-time with no zone is read as IST, not as the runner's UTC. */
export function istTime(v) {
  const t = String(v).trim()
  if (/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(:\d{2}(\.\d+)?)?$/.test(t)) return Date.parse(`${t.replace(' ', 'T')}+05:30`)
  return Date.parse(t)
}

/** A clip read from one list item, or null when it has no Hindi title or no clip file. */
export function readClip(item) {
  const all = leaves(item)
  const byKey = (keys) => all.filter(([k]) => keys.includes(k.toLowerCase())).map(([, v]) => v.trim())
  const title = [...byKey(TITLE_KEYS), ...all.map(([, v]) => v.trim())].find((v) => DEV.test(v) && v.length >= 10 && v.length <= 160 && !/^https?:/.test(v)) ?? ''
  const text = byKey(TEXT_KEYS).join('\n').slice(0, 4000)
  // The list gives the clip's files as full addresses or as paths on the IANS video store (thumbnail, video_preview), e.g.
  // videos_thumbnails/<name>.jpg or videos_watermark/<name>.mp4 (seen 30 Dec 2026); the RAW file is videos/<name>-raw.mp4.
  const names = []
  for (const [, v] of all) {
    const m = v.trim().split('?')[0].match(/(?:^|\/)(videos(?:_watermark|_thumbnails)?)\/([A-Za-z0-9_.%-]{5,150}?)(-raw)?\.(mp4|jpe?g|png|webp)$/i)
    if (m) names.push({ kind: m[1].toLowerCase(), name: m[2], raw: !!m[3], mp4: m[4].toLowerCase() === 'mp4' })
  }
  const pick = names.find((n) => n.kind === 'videos' && n.mp4) ?? names.find((n) => n.kind === 'videos_watermark') ?? names.find((n) => n.kind === 'videos_thumbnails')
  const name = pick?.name ?? ''
  const files = name ? [`${CLIP_HOST}videos/${name}-raw.mp4`, `${CLIP_HOST}videos/${name}.mp4`] : []
  const times = all
    .filter(([k]) => /(date|time|created|published|updated|modified)/i.test(k))
    .map(([, v]) => istTime(v))
    .filter((t) => !Number.isNaN(t))
  const at = times.length ? Math.max(...times) : null
  if (!title || !name) return null
  return { title: title.replace(/\s+/g, ' '), text, name, files, at }
}

/** Footage that another channel shot: IANS marks it "Source: …" (often "…/YT"). Such clips are never used. */
export function looksThirdParty(s) {
  return /\bsource\s*[:\-]/i.test(s) || /\/\s*YT\b/i.test(s) || /सोर्स\s*[:\-]/.test(s) || /साभार/.test(s) || /courtesy/i.test(s)
}

const UP_WORDS = ['उत्तर प्रदेश', 'यूपी', 'लखनऊ', 'अयोध्या', 'वाराणसी', 'काशी', 'प्रयागराज', 'कानपुर', 'आगरा', 'मथुरा', 'मेरठ', 'गोरखपुर', 'गोंडा', 'मैनपुरी', 'रामपुर', 'बरेली', 'नोएडा', 'गाजियाबाद', 'योगी', 'अखिलेश', 'सपा', 'मायावती', 'बसपा', 'आजम', 'केशव मौर्य', 'Lucknow', 'Ayodhya', 'UP ']

/** Higher first: UP stories, then newer. */
export function score(clip, now = Date.now()) {
  const s = `${clip.title}\n${clip.text}`
  const up = UP_WORDS.some((w) => s.includes(w)) ? 1000 : 0
  const ageMin = clip.at ? (now - clip.at) / 60_000 : 600
  return up - ageMin
}

/** The slug of an IANS Reel: ians-<clip name>, a plain slug of at most 70 characters. */
export function clipSlug(name) {
  const s = String(name).toLowerCase().replace(/%20/g, '-').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 64).replace(/-+$/, '')
  return `ians-${s || 'clip'}`
}

/** The line in the YouTube description that marks which clip a Short came from (so a clip is never posted twice). A short
 * code made from the clip's file name, with no agency name in it (owner 30 Dec 2026: "IANS ka credit mention mat kro"). */
export const marker = (name) => `Ref: ${createHash('sha1').update(String(name)).digest('hex').slice(0, 10)}`

/** How many IANS Shorts went up since midnight IST, from the channel's latest uploads. */
export function postedToday(uploads, now = Date.now()) {
  const istMidnight = Date.parse(new Date(now + 330 * 60_000).toISOString().slice(0, 10) + 'T00:00:00+05:30')
  return uploads.filter((it) => /(^|\n)Ref: [0-9a-f]{10}($|\n)/.test(String(it?.snippet?.description ?? '')) && Date.parse(it?.snippet?.publishedAt ?? '') >= istMidnight).length
}

const norm = (t) => String(t ?? '').replace(/[^\p{L}\p{N}]+/gu, '').slice(0, 30)
/** Already on the channel: its marker is in a description, or (for Shorts posted by hand before markers) the same title. */
export const alreadyPosted = (uploads, name, title = '') => uploads.some((it) => String(it?.snippet?.description ?? '').includes(marker(name)) || (norm(title).length >= 12 && norm(it?.snippet?.title) === norm(title)))

const UP_TAG = /(उत्तर प्रदेश|यूपी|लखनऊ|अयोध्या|योगी|अखिलेश|सपा|मायावती|बसपा|आजम)/

/**
 * The speaker and the words of a statement clip's headline, or null. IANS writes statement headlines as "<context> पर <speaker>
 * बोले, <words>", "<speaker> ने कहा, <words>", "<speaker>: <words>" or "<speaker> का बयान, <words>" (seen 30 Dec 2026). The words
 * become the hook in the Reel's first 1.5 seconds and the title takes the form that did best on the channel (16-29 Dec 2026: the
 * 7-second statement Shorts "<speaker>: “<words>”" had 500-1,050 views each): owner 30 Dec 2026, "konsa topic, content stragegy /
 * kaise hooks se ... vo tum dekho".
 */
export function splitQuote(title) {
  const t = String(title ?? '').replace(/\s+/g, ' ').replace(/[“”"]/g, '').trim()
  const patterns = [
    /^(?:(.{2,60}?) पर )?(.{2,40}?) (?:बोले|बोलीं|ने कहा|ने बोला|का बयान|का दावा|का पलटवार|का तंज|का हमला)[,:]\s*(.{8,140})$/,
    /^(.{2,40}?)\s*:\s*(.{8,140})$/,
  ]
  for (const re of patterns) {
    const m = t.match(re)
    if (!m) continue
    const [speaker, words] = m.length === 4 ? [m[2], m[3]] : [m[1], m[2]]
    let s = speaker.trim()
    // "सपा-कांग्रेस गठबंधन पर अखिलेश यादव" keeps only the name after the last " पर ".
    if (s.includes(' पर ')) s = s.split(' पर ').pop().trim()
    const w = words.trim().replace(/[।.]+$/, '')
    if (s.split(' ').length > 5 || w.length < 8) continue
    return { speaker: s, words: w }
  }
  return null
}

/** The YouTube title: "<speaker>: “<words>” #Shorts" for a statement, else the IANS headline, at most 100 characters. */
export function ytTitle(title) {
  const q = splitQuote(title)
  const base = q ? `${q.speaker}: “${q.words}”` : String(title).replace(/\s+/g, ' ').trim()
  const room = 100 - ' #Shorts'.length
  const cut = base.length > room ? `${base.slice(0, room - 2).replace(/\s+\S*$/, '')}…${q ? '”' : ''}` : base
  return `${cut} #Shorts`
}

/** The hook shown big for the Reel's first 1.5 seconds: the statement's words, else the headline. */
export const hookFor = (title) => splitQuote(title)?.words ?? String(title).replace(/\s+/g, ' ').trim()

/** The YouTube description: the words, who said them, a question to answer in the comments, the site, tags and the Ref line. */
export function ytDescription(title, name) {
  const q = splitQuote(title)
  const head = q ? `“${q.words}”\n— ${q.speaker}` : String(title).trim()
  const tags = `#NewsEdition #HindiNews${UP_TAG.test(title) ? ' #UttarPradesh #UPPolitics' : ''} #Shorts`
  return `${head}\n\n${q ? 'इस बयान पर आपकी क्या राय है?' : 'आपकी क्या राय है?'} कमेंट में बताइए और रोज़ की ताज़ा खबरों के लिए News Edition को सब्सक्राइब करें।\n\nताज़ा खबरें: newsedition.in\n\n${tags}\n\n${marker(name)}`
}

/** The caption on Instagram, Facebook and X: the headline, a question for the comments and the channel's tags (no link, no outlet name). */
export const captionFor = (title) => `${title}\n\n${splitQuote(title) ? 'आप इस बयान से सहमत हैं?' : 'आपकी क्या राय है?'} कमेंट में बताइए।\n\n#NewsEdition #HindiNews${UP_TAG.test(title) ? ' #UttarPradesh' : ''}`
