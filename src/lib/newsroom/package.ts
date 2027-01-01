/**
 * The 3D news package (owner 25 Dec 2026): the newsroom's three daily videos become short Hindi news packages with a
 * hook in the first seconds, an open question that the end answers, big moving captions, 3D charts and maps, and the
 * real, reuse-allowed photo of each person (the workflow finds it on Wikimedia Commons; no photo, no card).
 *
 * Pure and unit-tested: the prompt, the parser and the checks. The site writes the package (lib/newsroom/packageRun.ts),
 * the workflow `news-package.yml` voices and renders it (newsroom/package/).
 */
import type { Message } from '@/lib/social/xcopy'

export const PACKAGE_SCENE_TYPES = ['hook', 'teaser', 'headline', 'number', 'points', 'bars', 'quote', 'person', 'map', 'timeline', 'change', 'poll'] as const
export type PackageSceneType = (typeof PACKAGE_SCENE_TYPES)[number]

export interface PackagePerson {
  key: string
  /** The name in Hindi, as said on screen. */
  name: string
  /** The name in English, to find the person's own photo on Wikidata and Commons. */
  nameEn: string
  role: string
}

/** A real place or building of the story: its reuse-allowed photo from Wikimedia Commons moves behind the graphics (1 Jan 2027). */
export interface PackagePlace {
  key: string
  /** The name shown with the photo ("फ़ाइल फ़ोटो: राष्ट्रपति भवन"). */
  name: string
  /** The English name the photo's file must carry. */
  nameEn: string
}

/**
 * Licensed stock clips (Pixabay) a scene may have moving behind it, shown as "प्रतीकात्मक दृश्य". Each word is one clip somebody has
 * looked at (newsroom/package/backgrounds.mjs): things, never people or an event, so none is taken for the story's own pictures.
 */
export const PACKAGE_CLIPS = ['flag', 'wheat', 'harvest', 'tractor', 'rain', 'station', 'powerline', 'solar'] as const

export interface PackageScene {
  type: PackageSceneType
  /** What the narrator says, as written (digits allowed). */
  vo: string
  /** The same words as the voice reads them: numbers spelt out in Hindi (hindiSpoken). */
  say: string
  /** Lower third: a short label and a headline. */
  strap?: [string, string]
  [key: string]: unknown
}

export interface NewsPackage {
  title: string
  summary: string
  hashtags: string[]
  region: string
  tag: string
  ticker: string[]
  people: PackagePerson[]
  places: PackagePlace[]
  scenes: PackageScene[]
}

/** Indian states the renderer can draw (Natural Earth names; Jammu and Kashmir and Ladakh are never drawn). */
export const PACKAGE_REGIONS = [
  'Uttar Pradesh', 'Uttarakhand', 'Punjab', 'Haryana', 'Delhi', 'Rajasthan', 'Madhya Pradesh', 'Bihar', 'Jharkhand', 'Chhattisgarh',
  'Maharashtra', 'Gujarat', 'Karnataka', 'Kerala', 'Tamil Nadu', 'Telangana', 'Andhra Pradesh', 'Odisha', 'West Bengal', 'Assam',
  'Himachal Pradesh', 'Goa',
]

/** Spoken Hindi characters a package may hold: about 13 a second, so 40 to 53 seconds of voice in a Short under a minute. */
export const PACKAGE_MIN_CHARS = 480
export const PACKAGE_MAX_CHARS = 690

/** Outlets and agencies whose names never appear in what NewsEdition writes or says (owner's standing rule). */
const OUTLETS = /\b(PTI|ANI|IANS|UNI|Reuters|AP|AFP|Bloomberg|NDTV|Aaj ?Tak|ABP|Zee|India TV|Republic|News18|Times of India|TOI|Hindustan Times|Indian Express|The Hindu|BBC|CNN|Dainik Jagran|Amar Ujala|Dainik Bhaskar|Live ?Hindustan|Navbharat)\b|पीटीआई|एएनआई|आईएएनएस|रॉयटर्स|एनडीटीवी|आज ?तक|एबीपी|ज़ी न्यूज़|जी न्यूज|इंडिया टीवी|रिपब्लिक|न्यूज़18|दैनिक जागरण|अमर उजाला|दैनिक भास्कर|हिंदुस्तान टाइम्स|बीबीसी/i
/** What a flashy package must never be about or say: harm to a person, a victim, a child, faith or caste. */
const B = `(?:^|[\\s,.!?।'"‘’“”:;()\\-])`
const E = `(?:ों|ओं|े|ी|ि|ा)?(?=$|[\\s,.!?।'"‘’“”:;()\\-])`
const UNSAFE = new RegExp(`${B}(?:बलात्कार|दुष्कर्म|आत्महत्या|खुदकुशी|नाबालिग|पीड़ित|पीड़िता|हत्या|जाति|धर्म|मंदिर|मस्जिद|हिंदू|मुस्लिम|सिख|ईसाई|दलित|ब्राह्मण)${E}|\\b(?:rape|suicide|minor|murder|caste|religion|religious)\\b`, 'i')

// ── numbers read aloud ──────────────────────────────────────────────────────

const ONES = 'शून्य एक दो तीन चार पांच छह सात आठ नौ दस ग्यारह बारह तेरह चौदह पंद्रह सोलह सत्रह अठारह उन्नीस बीस इक्कीस बाईस तेईस चौबीस पच्चीस छब्बीस सत्ताईस अट्ठाईस उनतीस तीस इकतीस बत्तीस तैंतीस चौंतीस पैंतीस छत्तीस सैंतीस अड़तीस उनतालीस चालीस इकतालीस बयालीस तैंतालीस चवालीस पैंतालीस छियालीस सैंतालीस अड़तालीस उनचास पचास इक्यावन बावन तिरपन चौवन पचपन छप्पन सत्तावन अट्ठावन उनसठ साठ इकसठ बासठ तिरसठ चौंसठ पैंसठ छियासठ सड़सठ अड़सठ उनहत्तर सत्तर इकहत्तर बहत्तर तिहत्तर चौहत्तर पचहत्तर छिहत्तर सतहत्तर अठहत्तर उन्यासी अस्सी इक्यासी बयासी तिरासी चौरासी पचासी छियासी सत्तासी अट्ठासी नवासी नब्बे इक्यानवे बानवे तिरानवे चौरानवे पचानवे छियानवे सत्तानवे अट्ठानवे निन्यानवे'.split(' ')

/** A whole number in Hindi words, Indian style (लाख, करोड़); years from 1100 to 1999 as उन्नीस सौ छियासी. */
export function hindiNumber(n: number): string {
  if (!Number.isFinite(n) || n < 0 || n >= 1e12) return String(n)
  n = Math.floor(n)
  if (n < 100) return ONES[n]
  if (n >= 1100 && n < 2000 && n % 100 !== 0) return `${ONES[Math.floor(n / 100)]} सौ ${ONES[n % 100]}`
  const parts: string[] = []
  const units: [number, string][] = [[1e7, 'करोड़'], [1e5, 'लाख'], [1e3, 'हज़ार'], [100, 'सौ']]
  let rest = n
  for (const [size, word] of units) {
    if (rest >= size) {
      const q = Math.floor(rest / size)
      parts.push(`${q === 1 && size === 100 ? '' : `${hindiNumber(q)} `}${word}`.trim())
      rest %= size
    }
  }
  if (rest > 0) parts.push(ONES[rest])
  return parts.join(' ')
}

/** A line as the voice reads it: ₹, %, decimals and digits spelt out in Hindi words. */
export function hindiSpoken(text: string): string {
  const num = (raw: string) => {
    const clean = raw.replace(/,/g, '')
    if (clean.includes('.')) {
      const [a, b] = clean.split('.')
      return `${hindiNumber(Number(a))} दशमलव ${b.split('').map((d) => ONES[Number(d)]).join(' ')}`
    }
    return hindiNumber(Number(clean))
  }
  return text
    .replace(/[०-९]/g, (d) => String('०१२३४५६७८९'.indexOf(d)))
    .replace(/₹\s?([\d,]+(?:\.\d+)?)(?:\s?(करोड़|लाख|हज़ार|हजार))?/g, (_, n, u) => `${num(n)}${u ? ` ${u}` : ''} रुपये`)
    .replace(/([\d,]+(?:\.\d+)?)\s?%/g, (_, n) => `${num(n)} प्रतिशत`)
    .replace(/\d[\d,]*(?:\.\d+)?/g, (m) => num(m))
    .replace(/\+/g, ' से ज़्यादा')
    .replace(/\s+/g, ' ')
    .trim()
}

// ── the prompt ──────────────────────────────────────────────────────────────

export function buildPackagePrompt(a: { title: string; text: string; categoryName: string | null; rules?: string }): { system: string; user: string } {
  const system = `You are the senior producer of NewsEdition, a Hindi news channel for Uttar Pradesh and north India. You turn one checked news story into a 3D news package script for a YouTube Short / Instagram Reel of 45 to 55 seconds. Growth matters: the first 2 seconds must stop the scroll, and an open question keeps people watching to the end.

FACTS (strict):
- Use ONLY facts, names, numbers and dates that are in the story text. Never add anything.
- A claim or allegation by a person is said as their claim ("योगी का दावा है कि…", "…ने आरोप लगाया"), never as fact.
- "exact": true on a quote only when the quote is word for word in the story; otherwise false (shown as a claim).
- Never name a news outlet, agency or channel (no PTI, ANI, IANS, Reuters, newspapers or TV channels).
- Never name a religion or caste, a victim, a child, or how anyone died or was hurt.
- Old facts are not new: say when something happened if the story says so. A timeline date only where the story gives that date for that very event; otherwise write "फिर" or "अब" instead of a year.
- A "number" or "bars" value is a real quantity (money, people, votes, percent, days, years since). Never a form, seat, section, case or roll number.

LANGUAGE: simple spoken Hindi in Devanagari (Hindustani words people use daily). Acronyms in Devanagari (यूपी, सीएम). Numbers as digits (₹500, 10 लाख, 1986): the system reads them aloud.

STRUCTURE: 6 to 8 scenes, in this order:
1. "hook" (vo 5 to 7 s): the most surprising fact first. Use "from"/"to" for a real jump in an amount (₹25 → ₹500, 12 → 40), or "number"+"label" for one striking quantity (money, people, percent, years, days). Never use a form number, a section number, a date or a name as the number: when the story has no striking quantity, leave number empty and put the shock in "lines" (2 short punchy lines). No greeting, no channel name.
2. "teaser" (optional but preferred): who/where in one line, and "teaser": "आखिर में: …?" (up to 32 characters) an honest question that a LATER scene answers (a claim, a reason, what happens next). The vo ends with "…आखिर में जानिए…".
3. Middle scenes that explain, each ONE idea: "bars" (2 to 4 numbers to compare, same unit), "points" (2 or 3 short facts), "number" (one key figure), "map" (places in one Indian state), "timeline" (2 or 3 dated steps), "person" (a named person and 2 facts about them), "change" (one named leader out of a post and another in, or a post handed over), "headline".
4. The payoff: the scene that answers the teaser ("quote" of a named person, or "number"/"points").
5. "poll" last: a yes/no question to viewers about the story, vo asks them to comment and subscribe.

PICTURES: every scene needs a real picture. "people": every well-known public figure the story is about (up to 3). "places": 2 to 4 real, well-known buildings or institutions that the story itself names or that the named office works from (English name as Wikipedia writes it, e.g. Rashtrapati Bhavan, Supreme Court of India, Kurukshetra University; for a constitutional question also Constitution of India); never a town, district or road, and never a place that has nothing to do with the story. Put the place that fits each scene in its "bg"; two scenes in a row never have the same "bg". At most 2 scenes may have "clip" instead, one of ${JSON.stringify(PACKAGE_CLIPS)}, only when that thing is what the scene is about ("flag" for a government or national subject).

Every scene adds something new: never repeat a fact or a quote in two scenes. The poll question is one natural Hindi sentence.

LENGTH: all vo together about 520 to 600 Hindi characters, counted as spoken: a number counts as its words ("88,000" is "अट्ठासी हज़ार"), about 13 characters a second. So with 7 scenes each vo is about 80 characters: one short sentence, two only when both are very short, never over 110. On-screen text is short: strap label up to 14 characters, strap headline up to 34, points up to 38 characters each, ticker lines up to 45.

Answer JSON only:
{
 "title": "YouTube title in Hindi, up to 70 characters, a curiosity hook with the key fact, no clickbait lies",
 "summary": "2 sentences in Hindi for the description",
 "hashtags": ["#UP", "#..."] (3 to 5),
 "region": one of ${JSON.stringify(PACKAGE_REGIONS)} when the story is about one state, else "",
 "tag": "बड़ी ख़बर" or "ब्रेकिंग" or "खास रिपोर्ट",
 "ticker": [4 short Hindi facts from the story],
 "people": [{"key": "p1", "name": "Hindi name", "name_en": "English name", "role": "Hindi post, e.g. मुख्यमंत्री"}] (named public figures only, up to 3),
 "places": [{"key": "b1", "name": "राष्ट्रपति भवन", "name_en": "Rashtrapati Bhavan"}],
 "scenes": [
  {"type": "hook", "vo": "...", "strap": ["label", "headline"], "from": "₹25", "from_label": "पहले", "to": "₹500", "to_label": "अब", "lines": ["short line", "short line"], "photo": "p1", "bg": "b1"},
  {"type": "hook", "vo": "...", "strap": [...], "number": "10 लाख+", "label": "short label", "lines": [...], "photo": "p1"},
  {"type": "teaser", "vo": "...", "strap": [...], "title": "who/where line", "teaser": "आखिर में: …?", "photo": "p1"},
  {"type": "bars", "vo": "...", "strap": [...], "title": "what is compared (unit)", "items": [{"label": "1986 से", "value": 25, "show": "₹25"}, {"label": "अब", "value": 500, "show": "₹500", "hi": true}]},
  {"type": "points", "vo": "...", "strap": [...], "title": "...", "points": ["...", "..."]},
  {"type": "number", "vo": "...", "strap": [...], "kicker": "...", "value": "75,000", "label": "...", "lines": ["...", "..."]},
  {"type": "map", "vo": "...", "strap": [...], "title": "...", "places": [{"hi": "लखनऊ", "en": "Lucknow"}]},
  {"type": "timeline", "vo": "...", "strap": [...], "kicker": "...", "items": [{"date": "...", "text": "..."}]},
  {"type": "person", "vo": "...", "strap": [...], "photo": "p1", "lines": ["...", "..."]},
  {"type": "change", "vo": "...", "strap": [...], "title": "short line", "out": "p1", "out_label": "पद से हटे", "in": "p2", "in_label": "नई ज़िम्मेदारी", "bg": "b2"},
  {"type": "headline", "vo": "...", "strap": [...], "kicker": "...", "title": "...", "sub": "..."},
  {"type": "quote", "vo": "...", "strap": [...], "photo": "p1", "kicker": "2 to 4 words that fit this quote", "quote": "short quote, use | for a line break", "more": "the second thing they said, up to 60 characters, or empty", "exact": false},
  {"type": "poll", "vo": "...", "question": "short question, use | for a line break"}
 ]
}
(The examples show every scene type; use each type at most once, except points. "photo" only for a person in "people". "people" are only well-known public figures (leaders, ministers, stars, players); an official or a local person is named in the vo, not given a person or quote scene.)`
  const user = `${a.rules ? `${a.rules}\n\n` : ''}Category: ${a.categoryName ?? 'News'}\nHeadline: ${a.title}\n\nStory:\n${a.text.slice(0, 6000)}`
  return { system, user }
}

// ── reading and checking the answer ─────────────────────────────────────────

const str = (v: unknown, max = 200) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '')
const strs = (v: unknown, n: number, max = 80) => (Array.isArray(v) ? v.map((x) => str(x, max)).filter(Boolean).slice(0, n) : [])

function parseScene(raw: unknown, people: Set<string>, places: Set<string>): PackageScene | null {
  if (!raw || typeof raw !== 'object') return null
  const o = raw as Record<string, unknown>
  const type = str(o.type, 20) as PackageSceneType
  if (!PACKAGE_SCENE_TYPES.includes(type)) return null
  const vo = str(o.vo, 260)
  if (!vo) return null
  const strapRaw = strs(o.strap, 2, 40)
  const scene: PackageScene = { type, vo, say: hindiSpoken(vo) }
  if (strapRaw.length === 2) scene.strap = [strapRaw[0], strapRaw[1]]
  const photo = str(o.photo, 10)
  if (photo && people.has(photo)) scene.photo = photo
  const bg = str(o.bg, 10)
  if (bg && places.has(bg)) scene.bg = bg
  const clip = str(o.clip, 20)
  if ((PACKAGE_CLIPS as readonly string[]).includes(clip)) scene.clip = clip
  const copy = (k: string, max = 80) => {
    const v = str(o[k], max)
    if (v) scene[k] = v
  }
  switch (type) {
    case 'hook':
      for (const k of ['from', 'from_label', 'to', 'to_label', 'number', 'label']) copy(k, 30)
      scene.lines = strs(o.lines, 2, 40)
      break
    case 'teaser':
      copy('title', 50)
      copy('teaser', 60)
      break
    case 'bars': {
      copy('title', 60)
      const items = Array.isArray(o.items) ? o.items : []
      scene.items = items
        .map((it) => (it && typeof it === 'object' ? (it as Record<string, unknown>) : null))
        .filter((it): it is Record<string, unknown> => !!it && Number.isFinite(Number(it.value)) && Number(it.value) >= 0)
        .slice(0, 4)
        .map((it) => ({ label: str(it.label, 20), value: Number(it.value), show: str(it.show, 16) || undefined, hi: it.hi === true || undefined }))
      break
    }
    case 'points':
      copy('title', 50)
      scene.points = strs(o.points, 3, 60)
      break
    case 'number':
      copy('kicker', 40)
      copy('value', 16)
      copy('label', 40)
      scene.lines = strs(o.lines, 2, 60)
      break
    case 'map':
      copy('title', 50)
      scene.places = (Array.isArray(o.places) ? o.places : [])
        .map((p) => (p && typeof p === 'object' ? { hi: str((p as Record<string, unknown>).hi, 24), en: str((p as Record<string, unknown>).en, 40) } : null))
        .filter((p): p is { hi: string; en: string } => !!p && !!p.hi && !!p.en)
        .slice(0, 6)
      break
    case 'timeline':
      copy('kicker', 40)
      scene.items = (Array.isArray(o.items) ? o.items : [])
        .map((p) => (p && typeof p === 'object' ? { date: str((p as Record<string, unknown>).date, 20), text: str((p as Record<string, unknown>).text, 40) } : null))
        .filter((p): p is { date: string; text: string } => !!p && !!p.date && !!p.text)
        .slice(0, 3)
      break
    case 'person':
      scene.lines = strs(o.lines, 3, 60)
      break
    case 'change':
      copy('title', 40)
      for (const k of ['out', 'in']) if (people.has(str(o[k], 10))) scene[k] = str(o[k], 10)
      for (const k of ['out_label', 'in_label']) copy(k, 30)
      break
    case 'headline':
      copy('kicker', 40)
      copy('title', 90)
      copy('sub', 120)
      break
    case 'quote':
      copy('kicker', 30)
      copy('quote', 120)
      copy('more', 80)
      scene.exact = o.exact === true
      break
    case 'poll':
      copy('question', 70)
      break
  }
  return scene
}

export function parsePackage(raw: unknown): NewsPackage | null {
  if (!raw || typeof raw !== 'object') return null
  const o = raw as Record<string, unknown>
  const people = (Array.isArray(o.people) ? o.people : [])
    .map((p, i) => {
      if (!p || typeof p !== 'object') return null
      const q = p as Record<string, unknown>
      const key = /^p\d$/.test(str(q.key, 4)) ? str(q.key, 4) : `p${i + 1}`
      const person = { key, name: str(q.name, 40), nameEn: str(q.name_en, 60), role: str(q.role, 40) }
      return person.name && person.nameEn ? person : null
    })
    .filter((p): p is PackagePerson => !!p)
    .slice(0, 3)
  const keys = new Set(people.map((p) => p.key))
  const places = (Array.isArray(o.places) ? o.places : [])
    .map((p, i) => {
      if (!p || typeof p !== 'object') return null
      const q = p as Record<string, unknown>
      const place = { key: /^b\d$/.test(str(q.key, 4)) ? str(q.key, 4) : `b${i + 1}`, name: str(q.name, 40), nameEn: str(q.name_en, 60) }
      return place.name && /[a-z]{3}/i.test(place.nameEn) ? place : null
    })
    .filter((p): p is PackagePlace => !!p)
    .slice(0, 4)
  const placeKeys = new Set(places.map((p) => p.key))
  const scenes = (Array.isArray(o.scenes) ? o.scenes : []).map((s) => parseScene(s, keys, placeKeys)).filter((s): s is PackageScene => !!s).slice(0, 9)
  const region = str(o.region, 40)
  const pkg: NewsPackage = {
    title: str(o.title, 90),
    summary: str(o.summary, 400),
    hashtags: strs(o.hashtags, 5, 30).map((h) => (h.startsWith('#') ? h : `#${h}`).replace(/\s+/g, '')),
    region: PACKAGE_REGIONS.includes(region) ? region : '',
    tag: str(o.tag, 20) || 'बड़ी ख़बर',
    ticker: strs(o.ticker, 4, 60),
    people,
    places,
    scenes,
  }
  return pkg.title && pkg.scenes.length ? pkg : null
}

/** Every text a viewer sees or hears in the package. */
export function packageTexts(p: NewsPackage): string[] {
  const out = [p.title, p.summary, ...p.ticker, ...p.people.map((x) => `${x.name} ${x.role}`), ...(p.places ?? []).map((x) => x.name)]
  const walk = (v: unknown) => {
    if (typeof v === 'string') out.push(v)
    else if (Array.isArray(v)) v.forEach(walk)
    else if (v && typeof v === 'object') Object.entries(v).forEach(([k, x]) => !['say', 'en', 'photo', 'type', 'bg', 'clip', 'out', 'in'].includes(k) && walk(x))
  }
  p.scenes.forEach(walk)
  return out
}

const digitsOf = (s: string) => s.replace(/[०-९]/g, (d) => String('०१२३४५६७८९'.indexOf(d))).replace(/,/g, '')

/** What to cut when the voice is too long (1 Jan 2027: told only "too long", the writer kept sending more than 720 characters for two stories, and the slot stayed empty). */
function tooLong(p: NewsPackage, chars: number): string {
  const longest = p.scenes.map((s) => ({ type: s.type, n: s.say.length })).sort((a, b) => b.n - a.n).slice(0, 3)
  return `the voice is too long (${chars} spoken characters; the limit is ${PACKAGE_MAX_CHARS}): cut at least ${chars - PACKAGE_MAX_CHARS + 70} characters, drop a middle scene if needed, and shorten the longest vo first (${longest.map((l) => `${l.type} ${l.n}`).join(', ')})`
}

/** What is wrong with a package: an empty list means it may be voiced and rendered. */
export function checkPackage(p: NewsPackage, story: { text: string }): string[] {
  const issues: string[] = []
  const types = p.scenes.map((s) => s.type)
  if (types[0] !== 'hook') issues.push('the first scene must be the hook')
  if (types[types.length - 1] !== 'poll') issues.push('the last scene must be the poll')
  if (p.scenes.length < 5) issues.push('use 6 to 8 scenes')
  for (const t of PACKAGE_SCENE_TYPES) if (t !== 'points' && types.filter((x) => x === t).length > 1) issues.push(`use the ${t} scene only once`)
  const ti = types.indexOf('teaser')
  if (ti >= 0 && !types.slice(ti + 1).some((t) => t === 'quote' || t === 'number' || t === 'points' || t === 'person' || t === 'timeline')) issues.push('the teaser question needs a later scene that answers it')
  const chars = p.scenes.reduce((n, s) => n + s.say.length, 0)
  if (chars > PACKAGE_MAX_CHARS) issues.push(tooLong(p, chars))
  if (chars < PACKAGE_MIN_CHARS) issues.push(`the voice is too short (${chars} spoken characters; write about 560)`)
  const hook = p.scenes[0]
  if (hook && !(hook.from && hook.to) && !hook.number && !((hook.lines as string[]) ?? []).length) issues.push('the hook needs "from" and "to", a "number", or 2 short "lines"')
  const all = packageTexts(p)
  const joined = all.join(' \n ')
  if (OUTLETS.test(joined)) issues.push('do not name a news outlet or agency')
  if (UNSAFE.test(joined)) issues.push('leave out religion, caste, victims, children and harm')
  // Every number shown or said must be in the story.
  const source = new Set(digitsOf(story.text).match(/\d+(?:\.\d+)?/g) ?? [])
  const missing = new Set<string>()
  for (const t of all) for (const m of digitsOf(t).match(/\d+(?:\.\d+)?/g) ?? []) if (!source.has(m)) missing.add(m)
  for (const s of p.scenes) if (s.type === 'bars') for (const it of (s.items as { value: number }[]) ?? []) if (!source.has(String(it.value))) missing.add(String(it.value))
  if (missing.size) issues.push(`these numbers are not in the story: ${[...missing].slice(0, 6).join(', ')}`)
  for (const s of p.scenes) {
    if (s.type === 'quote') {
      if (!s.photo) issues.push('a quote needs the person (photo key from people)')
      if (s.exact && !story.text.replace(/\s+/g, ' ').includes(String(s.quote ?? '').replace(/\|/g, ' ').replace(/\s+/g, ' ').replace(/^['"‘“]|['"’”]$/g, ''))) s.exact = false
    }
    if (s.type === 'change' && !(s.out && s.in && s.out !== s.in && s.out_label && s.in_label)) issues.push('a change scene needs two different people ("out" and "in", keys from people) and both labels')
    if (s.type === 'bars' && ((s.items as unknown[]) ?? []).length < 2) issues.push('bars need 2 to 4 items')
    if (s.type === 'points' && ((s.points as unknown[]) ?? []).length < 2) issues.push('points need 2 or 3 items')
  }
  return issues
}

/** A second reader checks every statement of the package against the story (the writer model slips on dates and who did what). */
export function buildVerifyPrompt(p: NewsPackage, storyText: string): Message[] {
  const lines = packageTexts(p).filter((t) => t.length > 3)
  return [
    {
      role: 'system',
      content: 'You are a strict fact checker for a Hindi news channel. For each numbered line of on-screen text or narration, decide whether the story supports it (same facts, numbers, dates, people; a question, a call to comment or subscribe, the name of a real building or place, or a label like "बड़ी ख़बर" is fine; a claim said as a person\'s claim is fine if the story reports that claim). Answer JSON: {"unsupported": [{"line": number, "why": "short English reason"}]}. List only lines with a wrong or missing fact; an empty list when all are fine.',
    },
    { role: 'user', content: `Story:\n${storyText.slice(0, 6000)}\n\nLines:\n${lines.map((l, i) => `${i + 1}. ${l}`).join('\n')}` },
  ]
}

/** The checker's findings as retry issues for the writer (at most five). */
export function parseVerify(raw: unknown, p: NewsPackage): string[] {
  const lines = packageTexts(p).filter((t) => t.length > 3)
  const list = raw && typeof raw === 'object' && Array.isArray((raw as { unsupported?: unknown }).unsupported) ? (raw as { unsupported: unknown[] }).unsupported : []
  return list
    .map((u) => (u && typeof u === 'object' ? (u as Record<string, unknown>) : null))
    .filter((u): u is Record<string, unknown> => !!u && Number.isInteger(Number(u.line)) && !!lines[Number(u.line) - 1])
    .slice(0, 5)
    .map((u) => `not supported by the story: "${lines[Number(u.line) - 1].slice(0, 80)}" (${String(u.why ?? '').slice(0, 120)})`)
}

export function packageRetryNote(issues: string[]): string {
  return `Fix these and answer the whole JSON again: ${issues.join('; ')}.`
}

export function packageMessages(prompt: { system: string; user: string }): Message[] {
  return [{ role: 'system', content: prompt.system }, { role: 'user', content: prompt.user }]
}

/** Upload words: the YouTube title, description and tags, and one caption for Facebook, Instagram and Telegram. */
export function packageWords(p: NewsPackage, url: string, credits: string[] = []) {
  const tags = ['#NewsEdition', ...p.hashtags.filter((h) => h.toLowerCase() !== '#newsedition')].slice(0, 5)
  const poll = p.scenes.find((s) => s.type === 'poll')
  const question = String(poll?.question ?? '').replace(/\|/g, ' ')
  const title = `${p.title} #Shorts`.slice(0, 100)
  const description = [p.summary, question ? `आपकी राय: ${question} कमेंट में लिखिए।` : '', `पूरी खबर: ${url}`, credits.join('\n'), tags.join(' ')].filter(Boolean).join('\n\n').slice(0, 4900)
  const caption = [p.title, p.summary, question ? `आपकी राय: ${question}` : '', `पूरी खबर: ${url}`, tags.join(' ')].filter(Boolean).join('\n\n').slice(0, 2000)
  return { youtube: { title, description, tags: tags.map((t) => t.slice(1)) }, caption, title: p.title }
}

// ── government photos (owner 28 Dec 2026: "Haan, niyam jodo") ──────────────

/**
 * Government sites whose published copyright policy lets anyone reproduce their material free of charge, with no prior
 * permission, when the source is acknowledged (read 28 Dec 2026):
 * - PIB: https://pib.gov.in/Content/102_2_Copyright-Policy.aspx ("there is no need for any prior approval")
 * - PMO: https://www.pmindia.gov.in/?p=156 ("Material featured on this website may be reproduced free of charge")
 * Both exclude third-party material and ask for accurate use, not derogatory or misleading. Sites that ask for permission
 * first (NITI Aayog, Rashtrapati Bhavan, UP Police and most ministries) are not on the list, and neither are X accounts,
 * party or leaders' own handles, or any news agency or channel. Only photos, from the release the story itself cites.
 */
export const GOV_PHOTO_SITES = ['pib.gov.in', 'www.pib.gov.in', 'pmindia.gov.in', 'www.pmindia.gov.in']

/** The story's own source pages on those sites (from its sources list), at most three. */
export function govSourcePages(content: string): string[] {
  const out: string[] = []
  for (const m of content.matchAll(/href="(https:\/\/[^"\s]+)"/g)) {
    try {
      const u = new URL(m[1].replace(/&amp;/g, '&'))
      if (u.protocol === 'https:' && GOV_PHOTO_SITES.includes(u.hostname) && !out.includes(u.href)) out.push(u.href)
    } catch {
      /* not a URL */
    }
  }
  return out.slice(0, 3)
}
