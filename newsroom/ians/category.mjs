/**
 * Category playlists for IANS clips on the News Edition YouTube channel (owner 31 Dec 2026: "Playlist plan banao", after he
 * suggested separate Entertainment / Sports / Political Edition handles and we chose playlists on the main channel instead).
 * Each IANS Short goes into one of three public playlists by what it is about, so viewers who like one kind of news find more of
 * it; anything that fits none stays only in the channel's uploads.
 *
 * The category comes from the clip's own IANS fields first (tags, keywords, category, section, when they name a category), else
 * from Hindi words in its headline and text. No AI call, no cost. Pure, unit-tested in category.test.mjs.
 * Repository variable IANS_PLAYLISTS=off stops both the add right after upload (reel-post.mjs) and the daily fill (yt-tuner.mjs).
 */
import { splitQuote } from './pick.mjs'

export const CATEGORIES = {
  entertainment: {
    title: 'मनोरंजन | NewsEdition',
    description: 'फिल्म, टीवी और सितारों से जुड़ी ताज़ा खबरें और बयान, हिंदी में। NewsEdition',
    tags: '#मनोरंजन #Entertainment',
  },
  sports: {
    title: 'खेल | NewsEdition',
    description: 'क्रिकेट और बाकी खेलों की ताज़ा खबरें और खिलाड़ियों के बयान, हिंदी में। NewsEdition',
    tags: '#खेल #Sports',
  },
  politics: {
    title: 'राजनीति | NewsEdition',
    description: 'देश और उत्तर प्रदेश की राजनीति, नेताओं के ताज़ा बयान, हिंदी में। NewsEdition',
    tags: '#राजनीति #Politics',
  },
}

/** Category words as IANS (or any wire) may write them in a tag, keyword or section field. */
const FIELD = {
  entertainment: /\b(entertainment|bollywood|cinema|movies?|films?|showbiz|celebrity|celebrities|television|tv|music|ott|web ?series)\b|मनोरंजन|बॉलीवुड|फिल्म|सिनेमा/i,
  sports: /\b(sports?|cricket|football|hockey|tennis|badminton|kabaddi|wrestling|olympics?|ipl|bcci|icc|athletics|chess)\b|खेल|क्रिकेट/i,
  politics: /\b(politics?|political|elections?|parliament|assembly|polls?)\b|राजनीति|चुनाव|संसद/i,
}

const SPORTS = /(क्रिकेट|क्रिकेटर|टीम इंडिया|भारतीय टीम|मैच|टेस्ट मैच|वनडे|टी20|टी-20|आईपीएल|IPL|बीसीसीआई|BCCI|विश्व कप|वर्ल्ड कप|चैंपियंस ट्रॉफी|ओलंपिक|एशियाई खेल|कॉमनवेल्थ|फुटबॉल|हॉकी|टेनिस|बैडमिंटन|कबड्डी|कुश्ती|पहलवान|मुक्केबाज|बॉक्सिंग|शतरंज|एथलीट|खिलाड़ी|खिलाड़ियों|कप्तान|कोच|बल्लेबाज|गेंदबाज|विकेट|शतक|स्टेडियम|पदक|गोल्ड मेडल|कोहली|रोहित शर्मा|धोनी|बुमराह|शमी|गंभीर|सूर्यकुमार|हार्दिक पांड्या|शुभमन|नीरज चोपड़ा|सिंधु|मनु भाकर|विनेश फोगाट)/
// IANS writes film and TV stars' names in Latin letters inside Hindi headlines ("एयरपोर्ट पर Nia Sharma ने दिखाया फिटनेस स्वैग",
// 31 Dec 2026), so the celebrity-sighting words count, not only names.
const ENTERTAINMENT = /(फिल्म|फ़िल्म|बॉलीवुड|सिनेमा|अभिनेता|अभिनेत्री|एक्टर|एक्ट्रेस|अदाकारा|फिल्मस्टार|सुपरस्टार|बिग बॉस|टीवी शो|सीरियल|वेब सीरीज|ओटीटी|OTT|ट्रेलर|गाना|गायक|गायिका|सिंगर|संगीतकार|बॉक्स ऑफिस|निर्देशक|डायरेक्टर|रियलिटी शो|कपिल शर्मा|शाहरुख|सलमान|आमिर खान|अक्षय कुमार|अमिताभ|ऋतिक|रणबीर|रणवीर|दीपिका|आलिया|कंगना|प्रियंका चोपड़ा|कटरीना|अनुष्का|विक्की कौशल|कार्तिक आर्यन|अल्लू अर्जुन|प्रभास|एयरपोर्ट पर (?:दिख|स्पॉट)|स्पॉट हु|स्पॉटेड|पैपराजी|पपराजी|स्वैग|कपल गोल|ग्लैमरस|स्टाइलिश|फैशन|रेड कार्पेट|स्क्रीनिंग|प्रीमियर|शूटिंग|क्यूट अंदाज|Bollywood|Shah Rukh|Salman Khan|Bigg Boss)/
const POLITICS = /(भाजपा|बीजेपी|कांग्रेस|सपा|समाजवादी पार्टी|बसपा|आप पार्टी|आम आदमी पार्टी|टीएमसी|तृणमूल|राजद|जदयू|शिवसेना|एनसीपी|डीएमके|AIMIM|एआईएमआईएम|ओवैसी|विपक्ष|सांसद|विधायक|मंत्री|मुख्यमंत्री|सीएम|प्रधानमंत्री|पीएम मोदी|मोदी|राहुल गांधी|प्रियंका गांधी|सोनिया गांधी|खरगे|अमित शाह|राजनाथ|योगी|अखिलेश|मायावती|केजरीवाल|ममता|नीतीश|तेजस्वी|चुनाव|विधानसभा|लोकसभा|राज्यसभा|संसद|सरकार|गठबंधन|पलटवार|तंज|सियासत|सियासी|राजनीति|राजनीतिक|नेता|प्रवक्ता|इमरान मसूद|आजम खान|केशव मौर्य|ब्रजेश पाठक)/

const hits = (re, s) => (s.match(new RegExp(re.source, 'g')) ?? []).length

/**
 * The playlist category of a clip: 'entertainment' | 'sports' | 'politics' | null.
 * clip: { title, text?, fields? } where fields is the clip's tag / keyword / category text from the wire.
 * A statement by a political leader is politics even when it is about a cricketer or a film (the speaker decides).
 */
export function clipCategory(clip) {
  const fields = String(clip?.fields ?? '')
  const fromFields = Object.keys(FIELD).filter((k) => FIELD[k].test(fields))
  if (fromFields.length === 1) return fromFields[0]
  const title = String(clip?.title ?? '')
  const all = `${title}\n${clip?.text ?? ''}`
  const speaker = splitQuote(title)?.speaker ?? ''
  if (speaker && POLITICS.test(speaker)) return 'politics'
  // The headline counts double: the text often carries background words that are not what the clip is about.
  const score = (re) => hits(re, title) * 2 + hits(re, all)
  const s = { sports: score(SPORTS), entertainment: score(ENTERTAINMENT), politics: score(POLITICS) }
  // Among several categories the wire named, only those count.
  const pool = fromFields.length > 1 ? fromFields : Object.keys(s)
  const best = pool.filter((k) => s[k] > 0).sort((a, b) => s[b] - s[a])
  if (!best.length) return null
  if (best.length > 1 && s[best[0]] === s[best[1]]) return best.includes('politics') ? 'politics' : null
  return best[0]
}

/** The category tags a Short's description carries (so the upload step and the daily fill agree), or ''. */
export const categoryTags = (cat) => CATEGORIES[cat]?.tags ?? ''

/** The category a description's tags name, or null (Shorts posted before 31 Dec 2026 have none). */
export function categoryFromDescription(description) {
  const d = String(description ?? '')
  for (const [k, c] of Object.entries(CATEGORIES)) if (c.tags.split(' ').some((t) => new RegExp(`(^|\\s)${t}(\\s|$)`).test(d))) return k
  return null
}

/** An IANS Short (single clip or package) carries at least one "Ref: <10 hex>" line in its description. */
export const isIansShort = (description) => /(^|\n)Ref: [0-9a-f]{10}($|\n)/.test(String(description ?? ''))

/** The category of an upload already on the channel: its tags first, else its title read like a clip. Only IANS Shorts. */
export function uploadCategory({ title, description }) {
  if (!isIansShort(description)) return null
  return categoryFromDescription(description) ?? clipCategory({ title: String(title ?? '').replace(/#\S+/g, '').trim() })
}

export const playlistsOn = (env = process.env) => String(env.IANS_PLAYLISTS ?? '').trim() !== 'off'

/** Hours (IST) in which the hourly run may take a film or TV clip first, and how many such clips a day at most. */
export const MIX_HOURS = [12, 13, 14, 15, 16]
export const MIX_PER_DAY = 3

/**
 * The hourly pick's order with room for entertainment (weekly improvement round, 1 Jan 2027). pick.mjs puts every UP clip ahead of
 * everything else, so on a busy political day no film clip goes out at all; yet the three celebrity clips of 31 Dec (1-3 PM IST)
 * had 1,028-1,100 YouTube views each, the three best of that day. Between 12 and 5 PM IST, every second hour, the newest
 * entertainment clip comes first, at most MIX_PER_DAY a day. clips: in the normal order; uploads: the channel's latest uploads.
 * IANS_MIX=off keeps the normal order.
 */
export function withEntertainment(clips, uploads, now = Date.now(), env = process.env) {
  if (String(env.IANS_MIX ?? '').trim() === 'off' || clips[0]?.breaking) return clips
  const ist = new Date(now + 330 * 60_000)
  if (!MIX_HOURS.includes(ist.getUTCHours())) return clips
  const day = ist.toISOString().slice(0, 10)
  const done = uploads
    .filter((u) => uploadCategory({ title: u?.snippet?.title, description: u?.snippet?.description }) === 'entertainment')
    .map((u) => Date.parse(u?.snippet?.publishedAt ?? ''))
    .filter((at) => Number.isFinite(at) && new Date(at + 330 * 60_000).toISOString().slice(0, 10) === day)
  if (done.length >= MIX_PER_DAY || done.some((at) => now - at < 100 * 60_000)) return clips
  const pick = clips.filter((c) => clipCategory(c) === 'entertainment').sort((a, b) => (b.at ?? 0) - (a.at ?? 0))[0]
  return pick ? [pick, ...clips.filter((c) => c !== pick)] : clips
}
