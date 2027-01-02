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
const LEADERS = /नायब (?:सिंह )?सैनी|सीएम सैनी|CM सैनी|भूपेंद्र (?:सिंह )?हुड्डा|दीपेंद्र (?:सिंह )?हुड्डा|सुरजेवाला|मनोहर लाल(?! शर्मा)|राव इंद्रजीत|कृष्ण ?पाल गुर्जर|अनिल विज(?![\p{L}\p{M}])|कुमारी (?:शैलजा|सैलजा|सेलजा)|(?:दुष्यंत|अभय|अजय|दिग्विजय) (?:सिंह )?चौटाला|मोहन ?लाल बड़ौली|किरण चौधरी|श्रुति चौधरी|नवीन जिंदल|गौरव गौतम|राव नरेंद्र|nayab (?:singh )?saini|surjewala/iu
const PLAYERS = /विनेश फोगाट|बजरंग पूनिया|नीरज चोपड़ा|मनु भाकर/
const PEOPLE = { test: (s) => LEADERS.test(s) || PLAYERS.test(s) }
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
  if (STATE.test(head)) return 'हरियाणा'
  // A leader of the state speaking anywhere, named as the one who speaks ("आदिवासी विरोधी है मोदी सरकार", सुरजेवाला in the text).
  return LEADERS.test(head) && hasByte(clip) ? 'हरियाणा' : ''
}

const POLITICS = /(मुख्यमंत्री|सीएम|\bCM\b|मंत्री|सांसद|विधायक|विधानसभा|कांग्रेस|भाजपा|बीजेपी|\bBJP\b|इनेलो|जजपा|आप पार्टी|चुनाव|राज्यपाल|परिसीमन|विपक्ष|नेता प्रतिपक्ष|सियासत|सियासी)/
/** Haryana politics (owner 1 Jan 2027: "political news package bhi rakhna hai"): a leader of the state, or its politics in the headline. A crime is police news even when the victim is a politician. */
export const isPolitics = (clip) => (LEADERS.test(`${clip.title}\n${String(clip.text ?? '').slice(0, 300)}`) || POLITICS.test(clip.title)) && !/हत्या|मर्डर|फायरिंग|गोली मार|गिरफ्तार/.test(clip.title)

/**
 * A crime or police story: the people filmed around it (bystanders, customers, a crowd at the gate) are not the accused, but can be
 * taken for them, so their faces are blurred (owner's Karnal package, 1 Jan 2027; ians_blur.py).
 */
const CRIME = /पुलिस|गिरफ्तार|फायरिंग|गोली|गोलियां|बदमाश|गैंग|लूट|चोरी|ठगी|साइबर|तस्कर|एनकाउंटर|मुठभेड़|हत्या|मर्डर|आरोपी|फरार|हमला|मारपीट|अवैध|जब्त|हथियार|छापे|छापा|एसपी|थाना|\bFIR\b/
export const isCrime = (clip) => !isPolitics(clip) && CRIME.test(`${clip?.title ?? ''}\n${clip?.text ?? ''}`)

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
  [/निपाह|वायरस|डेंगू|स्वास्थ्य विभाग|अस्पताल|बीमारी/, 30, 'health'],
  [/पदक|गोल्ड|मेडल|पहलवान|कुश्ती|खिलाड़ी|चैंपियन|विनेश|नीरज चोपड़ा/, 25, 'Haryana sport'],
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
  if (isPolitics(clip)) { score += 35; reasons.push('Haryana politics +35') }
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

const PARTY_WORDS = new Set(['कांग्रेस', 'भाजपा', 'बीजेपी', 'सांसद', 'मंत्री', 'केंद्र', 'केंद्रीय', 'सरकार', 'मोदी', 'निशाना', 'साधा', 'हमला', 'नेता', 'बयान', 'बोले', 'बाइट', 'byte', 'सिंह', 'मुख्यमंत्री', 'दिल्ली', 'उन्होंने', 'लगाया', 'दौरान', 'मुद्दे'])
/**
 * The other side of a political story: a fresh clip in which another leader speaks on the same matter (three words of the matter
 * in common, no name shared), or null. The script and its check decide whether it truly answers.
 */
export function otherSide(story, pool, now = Date.now()) {
  const matter = [...words(`${story.title} ${String(story.text ?? '').slice(0, 500)}`)].filter((w) => !PARTY_WORDS.has(w))
  const who = `${story.title} ${story.text ?? ''}`.match(LEADERS)?.[0]
  return pool.find((c) => {
    if (c.name === story.name || !c.at || now - c.at > 40 * 3_600_000 || !hasByte(c) || neverTell(c)) return false
    const s = `${c.title} ${String(c.text ?? '').slice(0, 500)}`
    if (who && s.includes(who)) return false
    const w = words(s)
    return matter.filter((x) => w.has(x)).length >= 3 && POLITICS.test(s) && !sameStory(story.title, c.title)
  }) ?? null
}

/** Words that say a clip holds ordinary people's views, looked for in its headline only ("परिवार के 4 लोगों की मौत" is no reaction). */
const VIEWS = /(प्रतिक्रिया|जनता (?:की राय|बोली|ने कहा)|लोगों (?:की राय|ने (?:कहा|बताया|जताई|जताया|उठाए|रखी))|स्थानीय (?:लोग|लोगों|निवासी|निवासियों)|राहगीर|प्रत्यक्षदर्शी|चश्मदीद|vox ?pop|public reaction|people react|locals)/i
/**
 * Ordinary people speaking about this very story, or null: their views are in the headline, it is the same event, fresh, and
 * nobody has died in it unless the story itself says so. (1 Jan 2027: the looser test of the other packages, two words in common,
 * offered a fatal car accident as the "public reaction" to a shooting in Karnal.)
 */
export function peopleOn(story, pool, now = Date.now()) {
  return pool.find((c) => c.name !== story.name && c.at && now - c.at <= 40 * 3_600_000 && VIEWS.test(c.title) && !neverTell(c)
    && (!DEATHS.test(c.title) || DEATHS.test(story.title)) && sameStory(c.title, `${story.title} ${story.text ?? ''}`)) ?? null
}

/** Shortest quote worth showing, and the longest pause a viewer should sit through in one. */
const QUOTE_MIN_S = 3
const PAUSE_MAX_S = 2
/**
 * A quote cut to where the person really speaks. The transcript's times come from pieces of sound cut at pauses, so a quote can
 * start with seconds of silence (1 Jan 2027: 3.5 s before Karnal's police chief spoke; the quality check refused the package).
 * quiet = the clip's silent stretches [[from, to]]. Returns the quote with its captions moved along, or null when too little is
 * left or a long pause sits in the middle.
 */
export function tightQuote(b, quiet, air = 0.15) {
  let { start, end } = b
  for (const [x, y] of quiet) if (x <= start + 0.3 && y > start) start = Math.min(end, Math.max(start, y - air))
  for (const [x, y] of [...quiet].reverse()) if (y >= end - 0.3 && x < end) end = Math.max(start, Math.min(end, x + air))
  if (end - start < QUOTE_MIN_S || quiet.some(([x, y]) => x > start && y < end && y - x > PAUSE_MAX_S)) return null
  const r = (n) => Math.round(n * 100) / 100
  const moved = start - b.start
  const captions = (b.captions ?? []).map((c) => ({ ...c, start: r(Math.max(0, c.start - moved)), end: r(Math.min(end - start, c.end - moved)) })).filter((c) => c.end - c.start > 0.05)
  return { ...b, start: r(start), end: r(end), captions }
}

/** A mark of its own for each story's post, so one clip can never be posted twice, whatever slot asks. */
export const storySlug = (name) => `ians-pkg-haryana-${createHash('sha1').update(String(name)).digest('hex').slice(0, 10)}`

/** Below this a story is left alone (a death at home, a day old, nothing more): an empty slot is better. */
export const MIN_SCORE = -30

/** Stories still worth telling, best first: Haryana, fresh, our own footage, tellable, not told yet (by clip or by event). */
export function haryanaStories(clips, told, now = Date.now(), maxAgeH = 40, politicsFirst = false) {
  const seen = []
  return clips
    .map((c) => ({ ...c, place: haryanaPlace(c) }))
    .filter((c) => c.place && c.at && now - c.at <= maxAgeH * 3_600_000 && !neverTell(c) && !told.some((t) => sameStory(c.title, t)))
    .map((c) => ({ ...c, politics: isPolitics(c), ...haryanaScore(c, now) }))
    .filter((c) => c.score >= MIN_SCORE)
    .sort((a, b) => (politicsFirst ? Number(b.politics) - Number(a.politics) : 0) || b.score - a.score)
    .filter((c) => { const dup = seen.some((s) => sameStory(c.title, `${s.title} ${s.text}`)); seen.push(c); return !dup })
}

/** A story may be stopped by the quality check this often; then it is left alone. */
export const REFUSALS_MAX = 2

/** The stories the check stopped in the last two days (longer than a story stays fresh): { clip name: { n, at, why } }. */
export const refusedNow = (list, now = Date.now()) => Object.fromEntries(Object.entries(list ?? {}).filter(([, r]) => r && now - r.at < 48 * 3_600_000))

/** The list with one more refusal of a story; its reasons go to the writer next time, so the same version is never made again. */
export const addRefusal = (list, name, why, now = Date.now()) => ({ ...refusedNow(list, now), [name]: { n: (refusedNow(list, now)[name]?.n ?? 0) + 1, at: now, why: String(why).slice(0, 400) } })

/** Stories never stopped first, then those stopped once; one stopped twice is out (on 1 and 2 Jan 2027 one story was made and checked four times). */
export function withoutRefused(stories, list) {
  const n = (c) => list[c.name]?.n ?? 0
  return [...stories.filter((c) => !n(c)), ...stories.filter((c) => n(c) > 0 && n(c) < REFUSALS_MAX)]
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
/**
 * The YouTube "altered or synthetic" answer for a Haryana package (owner 1 Jan 2027, "Sabhi jagah hta do"; same line as
 * syntheticFromEnv in pipeline/youtube.mjs): false only when every part of the finished video is known to be real footage, plain
 * text or a generic narrator. An anchor, an AI picture or scene, a voice speaking as a named person, a part of an unknown kind, or
 * no parts at all is declared, so whatever is added to the package later stays labelled until it is listed here on purpose.
 */
const REAL_PARTS = new Set(['vo', 'byte'])
const PART_KEYS = new Set(['kind', 'voice', 'text', 'pictures', 'clip', 'start', 'end', 'headline', 'captions', 'crop', 'card'])
const STORY_KEYS = new Set(['hook', 'label', 'headline', 'outro', 'clip', 'parts', 'signoff_voice', 'blur'])
export function hasAiScene(story) {
  const parts = story?.parts
  if (!Array.isArray(parts) || !parts.length) return true
  if (Object.keys(story).some((k) => !STORY_KEYS.has(k))) return true
  return parts.some((p) => !REAL_PARTS.has(p?.kind) || Object.keys(p).some((k) => !PART_KEYS.has(k)))
}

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
