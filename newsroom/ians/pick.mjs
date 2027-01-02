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
  return { title: title.replace(/\s+/g, ' '), text, name, files, at, fields: fieldText(item) }
}

const FIELD_KEYS = /^(tags?|keywords?|categor(y|ies)|category_name|section|sections|genre|sub_?category|vertical|topic)$/i
/** The text of an item's tag / keyword / category fields (any depth, any shape), for the category playlists (category.mjs). */
export function fieldText(item, out = []) {
  if (Array.isArray(item)) item.forEach((v) => fieldText(v, out))
  else if (item && typeof item === 'object') {
    for (const [k, v] of Object.entries(item)) {
      if (FIELD_KEYS.test(k)) out.push(...leaves(v).map(([, x]) => x.trim()).filter((x) => x && x.length <= 80 && !/^https?:/.test(x)))
      else if (v && typeof v === 'object') fieldText(v, out)
    }
  }
  return [...new Set(out)].join(' | ').slice(0, 600)
}

/** Footage that another channel shot: IANS marks it "Source: …" (often "…/YT"). Such clips are never used. */
export function looksThirdParty(s) {
  return /\bsource\s*[:\-]/i.test(s) || /\/\s*YT\b/i.test(s) || /सोर्स\s*[:\-]/.test(s) || /साभार/.test(s) || /courtesy/i.test(s)
}

/** A clip up to this old is taken before any older one, and only these are fast enough for a second clip in the same hour. */
export const RECENT_MIN = 240

/**
 * May a clip that came in at `at` still go out as a single Reel? It may be at most `maxAgeMin` old (8 hours since 2 Jan 2027, owner:
 * "Haan, 8 ghante karo"; 4 before, when the wire was empty from early morning to 2 PM); one that came in after the last
 * run of the evening (11 PM IST) had no run to take it, so its age counts from the first run of the morning (7 AM IST). On 1 and
 * 2 Jan 2027 the night's clips ran out at or before mid-morning and no Reel followed. Ten minutes more, because a run on the hour reads
 * the list a minute or two later. The night's extra time stays at four hours (until 11 AM) whatever the limit: with eight, a clip of
 * 11 PM could go out at 3 PM the next day.
 */
export function freshEnough(at, now, maxAgeMin) {
  if (!at || now - at <= maxAgeMin * 60_000) return true
  const day = 86_400_000
  const seven = Math.floor((now + 330 * 60_000) / day) * day - 330 * 60_000 + 7 * 3_600_000 // today 7:00 IST
  return now >= seven && now - seven <= (Math.min(maxAgeMin, RECENT_MIN) + 10) * 60_000 && at >= seven - 8 * 3_600_000
}

/** What is wrong with the list items readClip cannot use, and how new the newest of them is, for the run's summary. */
export function unreadable(items, now = Date.now()) {
  const bad = (items ?? []).filter((it) => !readClip(it))
  if (!bad.length) return ''
  const noTitle = bad.filter((it) => !leaves(it).some(([k, v]) => TITLE_KEYS.includes(k.toLowerCase()) && DEV.test(v))).length
  const times = bad.flatMap((it) => leaves(it).filter(([k]) => /(date|time|created|published)/i.test(k)).map(([, v]) => istTime(v))).filter((t) => !Number.isNaN(t) && t <= now)
  return `${bad.length} not usable (${noTitle} without a Hindi title)${times.length ? `, the newest ${Math.round((now - Math.max(...times)) / 60_000)} min old` : ''}`
}

const UP_WORDS = ['उत्तर प्रदेश', 'यूपी', 'लखनऊ', 'अयोध्या', 'वाराणसी', 'काशी', 'प्रयागराज', 'कानपुर', 'आगरा', 'मथुरा', 'मेरठ', 'गोरखपुर', 'गोंडा', 'मैनपुरी', 'रामपुर', 'बरेली', 'नोएडा', 'गाजियाबाद', 'योगी', 'अखिलेश', 'सपा', 'मायावती', 'बसपा', 'आजम', 'केशव मौर्य', 'Lucknow', 'Ayodhya', 'UP ']

/** Recent, or of the night before 11 AM: the clips that could go out before the limit became eight hours. */
export const isRecent = (clip, now = Date.now()) => freshEnough(clip.at, now, RECENT_MIN)

/** Higher first: UP stories, then newer. */
export function score(clip, now = Date.now()) {
  const s = `${clip.title}\n${clip.text}`
  const up = UP_WORDS.some((w) => s.includes(w)) ? 1000 : 0
  const ageMin = clip.at ? (now - clip.at) / 60_000 : 600
  return up - ageMin
}

/**
 * Who speaks on what, from the agency's own file name: "020127_ed_short_imran_masood_on_iran" → "imran masood on iran"; '' when the
 * name says no such thing. On 2 Jan 2027 that clip's headline and text named nobody, and its Reel went out without the speaker.
 */
export function speakerHint(name) {
  const s = String(name ?? '').toLowerCase().replace(/%20/g, ' ').replace(/\.mp4$/, '').replace(/[^a-z0-9]+/g, ' ').replace(/^(\d+ )?(ed )?(shorts? )?/, '').replace(/( (raw|edit|new|final|\d+))+$/, '').trim()
  return /^[a-z]+( [a-z]+)+ on [a-z]/.test(s) ? s.slice(0, 80) : ''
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

/** The same clips with those not yet posted first, each group keeping its order (packages, 31 Dec 2026). */
export const unpostedFirst = (clips, posted) => [...clips.filter((c) => !posted(c)), ...clips.filter((c) => posted(c))]

const UP_TAG = /(उत्तर प्रदेश|यूपी|लखनऊ|अयोध्या|योगी|अखिलेश|सपा|मायावती|बसपा|आजम)/

/** Words that stand in a phrase about something, never in a person's name ("हमले पर", "ईरान को लेकर"). */
const NOT_A_NAME = new Set('पर में से को ने लेकर बारे है हैं था थे थी बयान हमला हमले मामला मामले मुद्दा मुद्दे विवाद युद्ध जंग चुनाव सवाल खबर ख़बर'.split(' '))
/** Can this be who speaks? On 2 Jan 2027 "ईरान पर हमले पर: “…”" went out with "— हमले पर" where the speaker's name belongs. */
export const canBeSpeaker = (s) => { const w = String(s ?? '').trim().split(/\s+/).filter(Boolean); return w.length > 0 && w.length <= 5 && !w.some((x) => NOT_A_NAME.has(x)) }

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
    if (/ पर$/.test(speaker.trim()) || !canBeSpeaker(s) || w.length < 8) continue
    return { speaker: s, words: w }
  }
  return null
}

/** The YouTube title: "<speaker>: “<words>” #Shorts" for a statement, else the IANS headline, at most 100 characters. */
export function ytTitle(title) {
  const q = splitQuote(title)
  // A headline that already quotes stays whole: it may say first whom the speaker talks about.
  const base = q && !/“[^”]+”/.test(title) ? `${q.speaker}: “${q.words}”` : String(title).replace(/\s+/g, ' ').trim()
  const room = 100 - ' #Shorts'.length
  const cut = base.length > room ? `${base.slice(0, room - 2).replace(/\s+\S*$/, '')}…${q ? '”' : ''}` : base
  return `${cut} #Shorts`
}

/** The hook shown big for the Reel's first 1.5 seconds: the statement's words, else the headline. */
export const hookFor = (title) => splitQuote(title)?.words ?? String(title).replace(/\s+/g, ' ').trim()

/** The YouTube description: the words, who said them, a question to answer in the comments, the site, tags (with the category
 * playlist's tags when known, category.mjs) and the Ref line. */
export function ytDescription(title, name, catTags = '', context = '') {
  const q = splitQuote(title)
  const head = q ? `“${q.words}”\n— ${q.speaker}` : String(title).trim()
  const tags = `#NewsEdition #HindiNews${UP_TAG.test(title) ? ' #UttarPradesh #UPPolitics' : ''}${catTags ? ` ${catTags}` : ''} #Shorts`
  return `${head}\n\n${context ? `${context}\n\n` : ''}${q ? 'इस बयान पर आपकी क्या राय है?' : 'आपकी क्या राय है?'} कमेंट में बताइए और रोज़ की ताज़ा खबरों के लिए News Edition को सब्सक्राइब करें।\n\nताज़ा खबरें: newsedition.in\n\n${tags}\n\n${marker(name)}`
}

/** The caption on Instagram, Facebook and X: the headline, its background in one sentence when known (iansTake.ts), a question for the comments and the channel's tags (no link, no outlet name). */
export const captionFor = (title, context = '') => `${title}\n\n${context ? `${context}\n\n` : ''}${splitQuote(title) ? 'आप इस बयान से सहमत हैं?' : 'आपकी क्या राय है?'} कमेंट में बताइए।\n\n#NewsEdition #HindiNews${UP_TAG.test(title) ? ' #UttarPradesh' : ''}`

// ── Breaking fast lane (owner 30 Dec 2026: "Haan, plan banao", after the offer that a big breaking clip goes out at once,
// without waiting for the hourly run, and that breaking days get a few more places) ─────────────────────────────────────

/** Breaking score a clip needs for the fast lane (repository variable IANS_BREAKING_MIN_SCORE, default 50, range 20-100). */
export const BREAKING_MIN_SCORE_DEFAULT = 50
/** Clips older than this many minutes are never fast-laned (IANS_BREAKING_MAX_AGE_MIN, default 90, range 15-240). */
export const BREAKING_MAX_AGE_MIN_DEFAULT = 90
/** Places a day on top of IANS_DAILY_CAP that only breaking clips may use (IANS_BREAKING_EXTRA, default 4, range 0-8). */
export const BREAKING_EXTRA_DEFAULT = 4

export function breakingSetting(raw, def, min, max) {
  const t = String(raw ?? '').trim()
  if (t === '') return def
  const n = Number(t)
  return Number.isInteger(n) && n >= min && n <= max ? n : def
}

const B_MARK = /(ब्रेकिंग|बड़ी खबर|बड़ी ख़बर|बड़ी ख़बर|बड़ी खबर|\bbreaking\b|just in)/i
const B_GRAVE = [
  /मौत|मौतें|मारे गए|मारे गये|की जान गई|जान चली गई|शहीद|निधन|नहीं रहे/,
  /हादसा|हादसे|दुर्घटना|भिड़ंत|पलटी|पटरी से उतर|क्रैश|दुर्घटनाग्रस्त/,
  /धमाका|धमाके|विस्फोट|ब्लास्ट|आतंकी|आतंकवादी|आतंकवाद|फायरिंग|गोलीबारी|मुठभेड़|एनकाउंटर|जानलेवा हमला|हमले में|हमला हुआ|ड्रोन हमला|मिसाइल|एयरस्ट्राइक|चाकू से|गोली मार/,
  /भूकंप|बाढ़|भूस्खलन|बादल फटा|सुनामी|चक्रवात|तूफान|तूफ़ान|आग लगी|भीषण आग|आग से|हिमस्खलन|भगदड़/,
]
const B_DECISION = /(सुप्रीम कोर्ट|हाईकोर्ट|हाई कोर्ट|अदालत का फैसला|फैसला सुनाया|गिरफ्तार|गिरफ्तारी|हिरासत|इस्तीफा|इस्तीफ़ा|बर्खास्त|निलंबित|छापा|छापेमारी|रेड|\bED\b|ईडी|सीबीआई|\bCBI\b|एनआईए|\bNIA\b|चुनाव नतीजे|नतीजे घोषित|मतगणना|हाई अलर्ट)/
const B_DECISION_SOFT = /(बड़ा फैसला|अलर्ट जारी|बड़ा ऐलान)/
const B_TOP = /(सुप्रीम कोर्ट|प्रधानमंत्री|पीएम मोदी|मोदी|राष्ट्रपति|गृह मंत्री|अमित शाह|रक्षा मंत्री|मुख्यमंत्री|सीएम योगी|योगी आदित्यनाथ|राहुल गांधी|अखिलेश|मायावती|सेना|वायुसेना|नौसेना)/
const B_TOLL = /(\d{1,4})\s*(?:से ज्यादा |से अधिक |लोगों |लोग |यात्रियों |जवानों |बच्चों )*(?:की मौत|मरे|मारे गए|की जान|शहीद|घायल|लापता)/
/** A clip about violence between religious groups never takes the fast lane (it still may go out in the normal hourly run). */
const B_COMMUNAL = /(दंगा|दंगे|सांप्रदायिक|साम्प्रदायिक|धार्मिक तनाव|मॉब लिंचिंग|लिंचिंग)|((हिंदू|हिन्दू|मुस्लिम|मुसलमान|मस्जिद|मंदिर|मदरसा|चर्च|गुरुद्वारा)[^।]{0,40}(हमला|हमले|तोड़फोड़|पथराव|आगजनी|झड़प))/

/**
 * How strongly a clip reads as big breaking news, from its Hindi headline and text only (no AI call, no cost): an explicit
 * BREAKING mark, deaths, accidents, attacks and disasters, arrests and court rulings, top leaders, a death toll, UP, and how
 * fresh it is. A plain statement with nothing grave in it loses points (a war of words is the normal lane's work). Pure.
 */
export function breakingScore(clip, now = Date.now(), maxAgeMin = BREAKING_MAX_AGE_MIN_DEFAULT) {
  const s = `${clip.title}\n${clip.text ?? ''}`
  const head = String(clip.title ?? '')
  const reasons = []
  if (B_COMMUNAL.test(s)) return { score: 0, reasons: ['communal subject: normal lane only'] }
  const ageMin = clip.at ? (now - clip.at) / 60_000 : null
  if (ageMin == null) return { score: 0, reasons: ['no time on the clip'] }
  if (ageMin > maxAgeMin) return { score: 0, reasons: [`${Math.round(ageMin)} min old (fast lane takes at most ${maxAgeMin})`] }
  let score = 0
  if (B_MARK.test(head)) { score += 40; reasons.push('breaking mark +40') }
  const grave = B_GRAVE.filter((re) => re.test(head)).length
  if (grave) { const p = 35 + (grave - 1) * 10; score += p; reasons.push(`grave event +${p}`) }
  else if (B_GRAVE.some((re) => re.test(s))) { score += 15; reasons.push('grave event in text +15') }
  if (B_DECISION.test(head)) { score += 25; reasons.push('arrest/ruling/raid/result +25') }
  else if (B_DECISION_SOFT.test(head)) { score += 10; reasons.push('big decision +10') }
  const toll = head.match(B_TOLL) ?? s.match(B_TOLL)
  if (toll && Number(toll[1]) >= 5) { score += 15; reasons.push(`toll ${toll[1]} +15`) }
  if (B_TOP.test(head)) { score += 10; reasons.push('top leader or forces +10') }
  if (UP_WORDS.some((w) => s.includes(w))) { score += 10; reasons.push('UP +10') }
  if (ageMin <= 30) { score += 15; reasons.push('under 30 min old +15') }
  else if (ageMin <= 60) { score += 5; reasons.push('under 60 min old +5') }
  if (splitQuote(head) && !grave && !B_DECISION.test(head) && !B_MARK.test(head)) { score -= 20; reasons.push('plain statement -20') }
  return { score: Math.max(0, Math.min(100, score)), reasons }
}

export const isBreaking = (clip, now = Date.now(), minScore = BREAKING_MIN_SCORE_DEFAULT, maxAgeMin = BREAKING_MAX_AGE_MIN_DEFAULT) =>
  breakingScore(clip, now, maxAgeMin).score >= minScore

/** The slug of a breaking IANS Reel: ians-brk-<clip>, so the site lets it past the Facebook gap between IANS Reels. */
export const breakingSlug = (name) => clipSlug(name).replace(/^ians-/, 'ians-brk-').slice(0, 70).replace(/-+$/, '')

/** The clip part of an IANS Reel slug (ians-… or ians-brk-…), to match a clip with a Reel run that is still going. */
export const slugCore = (slug) => String(slug ?? '').replace(/^ians-(brk-)?/, '')

/** The same clip: one core is the start of the other (a breaking slug may be cut shorter to stay within 70 characters). */
export const sameCore = (a, b) => a.length >= 12 && b.length >= 12 && (a.startsWith(b) || b.startsWith(a))

/**
 * Clips started on reel-post.yml in the last few hours, from the run titles ("Reel post <slug>"): a Short takes minutes to show
 * on YouTube, so a run 15 minutes later must not start the same clip again, and the day's count includes Reels still on the way.
 */
export function startedRuns(runs, now = Date.now(), hours = 6) {
  const istMidnight = Date.parse(new Date(now + 330 * 60_000).toISOString().slice(0, 10) + 'T00:00:00+05:30')
  const out = []
  for (const r of runs ?? []) {
    const m = String(r?.display_title ?? r?.name ?? '').match(/^Reel post (ians-\S+)/)
    const at = Date.parse(r?.created_at ?? '')
    if (!m || !Number.isFinite(at) || now - at > hours * 3_600_000) continue
    out.push({ core: slugCore(m[1]), breaking: m[1].startsWith('ians-brk-'), at, today: at >= istMidnight, done: r?.status === 'completed', ok: r?.conclusion === 'success', failed: r?.conclusion === 'failure' })
  }
  return out
}

/**
 * True when another ians-auto.yml run of this package kind (run titles "IANS pair" / "IANS roundup") started in the last 30
 * minutes and ended well or is still going, so a catch-up run (15 minutes after the slot, 31 Dec 2026) leaves the slot alone.
 * A failed earlier run does not count: then the catch-up makes the package. The 30 minutes are between the two runs' starts: a
 * catch-up waits in the queue while the slot's own run is going, which can take an hour (2 Jan 2027).
 */
export function packageSlotTaken(runs, kind, now = Date.now(), selfId = '') {
  const mine = Date.parse((runs ?? []).find((r) => selfId && String(r?.id ?? '') === String(selfId))?.created_at ?? '')
  if (Number.isFinite(mine)) now = mine
  return (runs ?? []).some((r) => {
    if (String(r?.id ?? '') === String(selfId) || String(r?.display_title ?? '') !== `IANS ${kind}`) return false
    const at = Date.parse(r?.created_at ?? '')
    if (!Number.isFinite(at) || now - at > 30 * 60_000 || at > now) return false
    return r?.status !== 'completed' || r?.conclusion === 'success'
  })
}
