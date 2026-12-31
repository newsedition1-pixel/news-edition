/**
 * Picking the day's Haryana stories from the IANS video wire (owner 31 Dec 2026: "Daily 2 Haryana k news package add krdo", the
 * topic left to us: "jo growth k liye accha ho views and followers badhe"). Pure helpers for ians/haryana-package.mjs,
 * unit-tested in haryana.test.mjs. No AI call here, no cost.
 *
 * What December 2026 showed: IANS carried about 20 separate Haryana stories in 31 days, most of them police and crime, fires and
 * accidents, never among the "short_videos" the other packages read; so they are searched by name (wire.mjs listHaryana). The
 * Haryana Shorts that ran best that month were police stories with a clear "what happened" (31,600 views in ten hours for the
 * Sonipat one), far ahead of politics, so those come first; deaths and gore lose points (YouTube's graphic-visuals rules).
 */
import { createHash } from 'node:crypto'

/** Districts and towns: [Hindi pattern, how the label shows it]. */
const PLACES = [
  ['गुरुग्राम|गुड़गांव|gurugram|gurgaon', 'गुरुग्राम'], ['फरीदाबाद|फ़रीदाबाद|faridabad', 'फरीदाबाद'], ['सोनीपत|sonipat|sonepat', 'सोनीपत'],
  ['पानीपत|panipat', 'पानीपत'], ['करनाल|karnal', 'करनाल'], ['रोहतक|rohtak', 'रोहतक'], ['हिसार|hisar', 'हिसार'], ['अंबाला|अम्बाला|ambala', 'अंबाला'],
  ['कुरुक्षेत्र|kurukshetra', 'कुरुक्षेत्र'], ['सिरसा|sirsa', 'सिरसा'], ['भिवानी|bhiwani', 'भिवानी'], ['झज्जर|jhajjar', 'झज्जर'], ['बहादुरगढ़|bahadurgarh', 'बहादुरगढ़'],
  ['पंचकूला|panchkula', 'पंचकूला'], ['यमुनानगर|yamunanagar', 'यमुनानगर'], ['रेवाड़ी|rewari', 'रेवाड़ी'], ['जींद|\\bjind\\b', 'जींद'], ['कैथल|kaithal', 'कैथल'],
  ['पलवल|palwal', 'पलवल'], ['नूंह|नूह|मेवात|\\bnuh\\b|mewat', 'नूंह'], ['फतेहाबाद|fatehabad', 'फतेहाबाद'], ['महेंद्रगढ़|नारनौल|mahendragarh|narnaul', 'महेंद्रगढ़'],
  ['चरखी[- ]?दादरी|charkhi', 'चरखी दादरी'], ['मानेसर|manesar', 'मानेसर'], ['हांसी|hansi', 'हांसी'],
].map(([re, name]) => ({ re: new RegExp(re, 'i'), name }))
const STATE = /हरियाणा|haryana/i
/** People whose news is Haryana news. Surnames alone are not enough (रणदीप हुड्डा the actor, "विज" inside विजिबिलिटी). */
const PEOPLE = /नायब (?:सिंह )?सैनी|भूपेंद्र (?:सिंह )?हुड्डा|दीपेंद्र (?:सिंह )?हुड्डा|अनिल विज(?![\p{L}\p{M}])|कुमारी शैलजा|कुमारी सैलजा|दुष्यंत चौटाला|अभय चौटाला|विनेश फोगाट|बजरंग पूनिया|nayab saini/iu
/** Another state named in the headline: then a mention of Haryana further down is only background. */
const ELSEWHERE = /पंजाब|दिल्ली|उत्तर प्रदेश|यूपी|मुजफ्फरनगर|मुजफ्फरपुर|सहारनपुर|राजस्थान|हिमाचल|कुल्लू|बिहार|उत्तराखंड|जम्मू|कश्मीर|मोहाली|लुधियाना|अमृतसर|संभल|मध्य प्रदेश|महाराष्ट्र|गुजरात|चंडीगढ़/

const textOf = (c) => `${c.title}\n${c.text ?? ''}`

/** The place a story is about, for the label on screen, or '' when it is not a Haryana story. */
export function haryanaPlace(clip) {
  const title = String(clip?.title ?? '')
  const head = `${title}\n${String(clip?.text ?? '').slice(0, 200)}`
  const name = (s) => PLACES.find((p) => p.re.test(s))?.name ?? ''
  if (name(title)) return name(title)
  if (STATE.test(title) || PEOPLE.test(title)) return name(head) || 'हरियाणा'
  if (ELSEWHERE.test(title)) return ''
  if (name(head)) return name(head)
  return STATE.test(head) ? 'हरियाणा' : ''
}

/** Stories an automatic package never tells: children, sexual violence, suicide, religious violence, gore, the film world. */
const NEVER = /(दुष्कर्म|बलात्कार|रेप(?![\p{L}\p{M}])|छेड़छाड़|यौन|पॉक्सो|pocso|नाबालिग|मासूम|किशोरी|बच्ची|आत्महत्या|खुदकुशी|सुसाइड|फांसी लगा|दंगा|दंगे|सांप्रदायिक|साम्प्रदायिक|मॉब लिंचिंग|गला रेत|सिर काट|टुकड़े-टुकड़े|शव के टुकड़े|अश्लील)/iu
const FILM = /(entertainment|bollywood|cinema|मनोरंजन)/i
/** Violence between religious groups, however it is put. */
const COMMUNAL = /(हिंदू|हिन्दू|मुस्लिम|मुसलमान|मस्जिद|मंदिर|मदरसा|चर्च|गुरुद्वारा)[^।]{0,40}(हमला|हमले|तोड़फोड़|पथराव|आगजनी|झड़प)/

export function neverTell(clip) {
  const s = textOf(clip)
  return NEVER.test(s) || COMMUNAL.test(s) || FILM.test(String(clip?.fields ?? ''))
}

const POINTS = [
  [/पुलिस|गिरफ्तार|फायरिंग|गोलियां|गोली|बदमाश|गैंग|लूट|चोरी|ठगी|साइबर|तस्कर|एनकाउंटर|मुठभेड़|थार|फरार|ASI|एसपी/, 40, 'police story'],
  [/नौकरी|भर्ती|योजना|पेंशन|किसान|फसल|गन्न|मुआवजा|बिजली|पानी|सड़क|स्कूल|छात्र|परीक्षा|टोल|महंगा|सस्ता/, 30, 'touches daily life'],
  [/पदक|गोल्ड|मेडल|पहलवान|कुश्ती|खिलाड़ी|चैंपियन|विनेश|नीरज चोपड़ा/, 25, 'Haryana sport'],
  [/मुख्यमंत्री|सीएम|विधानसभा|सरकार|कांग्रेस|भाजपा|बीजेपी|इनेलो|जजपा|चुनाव|राज्यपाल/, 20, 'state politics'],
  [/अनोखी|अनोखा|मिसाल|कमाल|हैरान|वायरल|जुगाड़/, 20, 'surprising'],
  [/आग|अग्निकांड|हादसा|टक्कर|दुर्घटना/, 15, 'fire or accident'],
  [/कोहरा|कोहरे|बारिश|ठंड|मौसम|ओले/, 10, 'weather'],
]
const DEATHS = /मौत|हत्या|शव|मर्डर|जान चली|जान गई|मारे गए/
/** Someone speaks in the clip: IANS lists the speakers ("Byte : …") or names the file so. */
export const hasByte = (clip) => /\bbytes?\s*[:\-]|बाइट\s*[:\-]/i.test(String(clip?.text ?? '')) || /byte/i.test(String(clip?.name ?? ''))

/** How well a story should do on our handles, from its headline and text only. Higher first; older loses a point an hour. */
export function haryanaScore(clip, now = Date.now()) {
  const reasons = []
  let score = 0
  for (const [re, p, why] of POINTS) if (re.test(clip.title)) { score += p; reasons.push(`${why} +${p}`) }
    else if (re.test(clip.text ?? '')) { const half = Math.round(p / 3); score += half; reasons.push(`${why} in text +${half}`) }
  if (hasByte(clip)) { score += 15; reasons.push('someone speaks +15') }
  if (DEATHS.test(clip.title)) { score -= 25; reasons.push('death in the headline -25') }
  const ageH = clip.at ? Math.max(0, (now - clip.at) / 3_600_000) : 24
  score -= Math.round(ageH)
  reasons.push(`${Math.round(ageH)} h old`)
  return { score, reasons }
}

const STOP = new Set(['हरियाणा', 'पुलिस', 'मामला', 'मामले', 'खबर', 'लोग', 'लोगों', 'बाद', 'साथ', 'लिए', 'गया', 'गई', 'गए', 'हुआ', 'हुई', 'हुए', 'दिया', 'किया', 'कहा', 'बताया', 'आरोप', 'रही', 'रहे', 'रहा', 'और', 'में', 'पर', 'से', 'को', 'की', 'के', 'का', 'ने', 'है', 'हैं', 'थी', 'था', 'थे', 'एक', 'दो', 'तीन', 'इस', 'उस', 'यह', 'तो', 'भी', 'नहीं', 'कर', 'होने', 'करने', 'news', 'newsedition', 'edition', 'shorts', 'hindinews', 'haryananews', 'कमेंट', 'बताइए', 'ताज़ा', 'खबरें', 'खबरों', 'रोज़', 'सब्सक्राइब', 'करें', 'आपकी', 'राय'])
const words = (s) => new Set(String(s ?? '').toLowerCase().replace(/[^\p{L}\p{M}\p{N}\s]/gu, ' ').split(/\s+/).filter((w) => w.length >= 3 && !STOP.has(w)))

/** Two pieces about one event: they share the place and at least a third of the shorter headline's own words (three or more). */
export function sameStory(title, other) {
  const a = words(title)
  const b = words(other)
  let n = 0
  for (const w of a) if (b.has(w)) n++
  return n >= 3 && n >= a.size * 0.34
}

/** A mark of its own for each story's post, so one clip can never be posted twice, whatever slot asks. */
export const storySlug = (name) => `ians-pkg-haryana-${createHash('sha1').update(String(name)).digest('hex').slice(0, 10)}`

/** Below this a story is left alone (a death at home, a day old, nothing more): an empty slot is better. */
export const MIN_SCORE = -30

/** Stories still worth telling, best first: Haryana, fresh, our own footage, tellable, not told yet (by clip or by event). */
export function haryanaStories(clips, told, now = Date.now(), maxAgeH = 40) {
  const seen = []
  return clips
    .map((c) => ({ ...c, place: haryanaPlace(c) }))
    .filter((c) => c.place && c.at && now - c.at <= maxAgeH * 3_600_000 && !neverTell(c) && !told.some((t) => sameStory(c.title, t)))
    .map((c) => ({ ...c, ...haryanaScore(c, now) }))
    .filter((c) => c.score >= MIN_SCORE)
    .sort((a, b) => b.score - a.score)
    .filter((c) => { const dup = seen.some((s) => sameStory(c.title, `${s.title} ${s.text}`)); seen.push(c); return !dup })
}

/** Readable phone numbers and number plates: such a picture is left out. */
export const privateText = (ocr) => /(?:\+?91[\s-]?)?[6-9]\d{4}[\s-]?\d{5}/.test(ocr) || /\b[A-Z]{2}[\s-]?\d{1,2}[\s-]?[A-Z]{1,3}[\s-]?\d{4}\b/.test(ocr)

/**
 * Picture ranges for each narrator line: the clip's own shots in order (they run along with the story), a new one for each line,
 * starting over when they are used up. needs = seconds each line lasts.
 */
export function sharePictures(shots, needs) {
  const out = []
  let i = 0
  for (const need of needs) {
    const mine = []
    let have = 0
    while (have < need && mine.length < shots.length) { const [a, b] = shots[i++ % shots.length]; mine.push([a, b]); have += b - a }
    out.push(mine)
  }
  return out
}

/** Shots between the cuts, trimmed at the edges, without the parts where a person speaks and without very short ones. */
export function shotsFrom(cuts, dur, taken = [], edge = 0.08, min = 1.2) {
  const marks = [0.2, ...cuts.filter((t) => t > 0.3 && t < dur - 0.5), dur - 0.4]
  const out = []
  for (let i = 0; i + 1 < marks.length; i++) {
    let parts = [[marks[i] + edge, marks[i + 1] - edge]]
    for (const [a, b] of taken) parts = parts.flatMap(([x, y]) => (b <= x || a >= y ? [[x, y]] : [[x, Math.min(y, a)], [Math.max(x, b), y]]))
    for (const [x, y] of parts) if (y - x >= min) out.push([Math.round(x * 100) / 100, Math.round(y * 100) / 100])
  }
  // A long shot counts as pieces of at most 6 s, so one picture never stands still under a whole line.
  return out.flatMap(([x, y]) => { const n = Math.ceil((y - x) / 6); const w = (y - x) / n; return Array.from({ length: n }, (_, k) => [Math.round((x + k * w) * 100) / 100, Math.round((x + (k + 1) * w) * 100) / 100]) })
}

const PLACE_TAG = { गुरुग्राम: '#Gurugram', फरीदाबाद: '#Faridabad', सोनीपत: '#Sonipat', पानीपत: '#Panipat', करनाल: '#Karnal', रोहतक: '#Rohtak', हिसार: '#Hisar', अंबाला: '#Ambala', कुरुक्षेत्र: '#Kurukshetra', सिरसा: '#Sirsa', भिवानी: '#Bhiwani', झज्जर: '#Jhajjar', पंचकूला: '#Panchkula', यमुनानगर: '#Yamunanagar', रेवाड़ी: '#Rewari', जींद: '#Jind', कैथल: '#Kaithal', पलवल: '#Palwal', नूंह: '#Nuh' }

/** The words that go out with the package: YouTube title and description, and the caption for Instagram, Facebook and X. */
export function haryanaTexts(plan, place, refs) {
  const tag = PLACE_TAG[place] ? ` ${PLACE_TAG[place]}` : ''
  const hook = plan.hook.trim()
  const where = place && !hook.includes(place) ? ` ${place === 'हरियाणा' ? 'हरियाणा की खबर' : `${place} की खबर`}` : ''
  const title = `${`${hook}${where}`.slice(0, 91).trim()} #Shorts`
  const said = plan.lines.filter((_, i) => i < 2).join('\n\n')
  return {
    title,
    description: `${hook}\n\n${plan.lines.join('\n\n')}\n\n${plan.outro} कमेंट में बताइए और हरियाणा की रोज़ की खबरों के लिए News Edition को सब्सक्राइब करें।\n\nताज़ा खबरें: newsedition.in\n\n#NewsEdition #HaryanaNews${tag} #HindiNews #Shorts\n\n${refs.join('\n')}`.slice(0, 4900),
    caption: `${hook}\n\n${said}\n\n${plan.outro} कमेंट में बताइए।\n\n#NewsEdition #HaryanaNews${tag} #HindiNews`.slice(0, 2000),
  }
}
