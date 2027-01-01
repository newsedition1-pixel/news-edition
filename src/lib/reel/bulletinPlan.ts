/**
 * The evening UP bulletin's plan (v2, 1 Jan 2027, after the owner found the first bulletin unprofessional: "Bhut hi bakwaas
 * banaya hai bulletin … poora unprofessional lag rha hai"). The model picks only Uttar Pradesh stories from the day's clips
 * (judged by what the clip is about, not by a tag) and writes, for each, a TV script a narrator reads: what happened, who said
 * what, why it matters, in 45 to 80 Hindi words, plus the speaker's name and post for the lower third. It also writes the
 * welcome, which may name only stories that are in the bulletin, and picks 3 or 4 of them for the headlines rundown. The
 * title is built by the pipeline from the first story that is in the bulletin (ians/bulletinText.mjs).
 * A second call checks every script against its clip; a story whose script is not supported is dropped, never kept without
 * narration. Fewer than MIN_STORIES good UP stories: no bulletin that day. Pure and unit-tested (bulletinPlan.test.ts).
 */
export interface BulletinClip {
  id: string
  title: string
  text?: string
}

export interface BulletinStory {
  id: string
  /** 'clip': from an agency clip; 'brief': from one of the site's own UP stories, shown with the map and key points only. */
  kind: 'clip' | 'brief'
  headline: string
  speaker: string
  post: string
  script: string
  /** 2 or 3 short key points shown on screen as the narrator says them (v4, 1 Jan 2027). */
  points: string[]
  /** The speaker's own words, copied from the source (kept only when the source has them word for word); '' if none. */
  quote: string
  /** The district or city, as the source names it; '' if none. */
  place: string
}

export interface BulletinPlan {
  stories: BulletinStory[]
  /** ids of the 3 or 4 stories read in the headlines rundown, most important first. */
  rundown: string[]
  intro: string
  outro: string
}

export const MIN_STORIES = 6
export const MAX_STORIES = 10
/** At most this many graphics stories from the site, and only on a day with too few clips. */
export const MAX_BRIEFS = 2
/** What one edition of the bulletin allows. */
export interface BulletinLimits {
  min: number
  max: number
  /** Graphics stories from the site's own reports. */
  briefs: number
  /** true: graphics stories only fill up to `min`; false: they stand beside the clips up to `briefs`. */
  briefsOnlyToFill: boolean
  /** Words a story's script may have. */
  words: [number, number]
}
export const EVENING: BulletinLimits = { min: MIN_STORIES, max: MAX_STORIES, briefs: MAX_BRIEFS, briefsOnlyToFill: true, words: [35, 95] }

/** Ids of the site's own stories start with this letter. */
export const BRIEF_ID = /^a\d+$/

const DEV = /[\u0900-\u097F]/
const BAD = /(साबित|सच्चाई|झूठा|गद्दार|देशद्रोही|मार\s*डाल|खत्म\s*कर\s*दो|IANS|आईएएनएस|एजेंसी|AI\b|https?:)/i
/** (English names too since the morning edition: the site's own stories are in English, and only those with "UP" in capitals were found.)
 *  Places, parties and leaders that tie a story to Uttar Pradesh (a check on top of the model's own judgement). */
export const UP_WORDS = /(उत्तर प्रदेश|यूपी|\bUP\b|लखनऊ|अयोध्या|वाराणसी|काशी|प्रयागराज|कानपुर|मेरठ|गोरखपुर|आगरा|मथुरा|बरेली|अलीगढ़|गाजियाबाद|ग़ाज़ियाबाद|नोएडा|मुरादाबाद|सहारनपुर|झांसी|रामपुर|आजमगढ़|बलिया|गोंडा|बस्ती|अमेठी|रायबरेली|सुल्तानपुर|फिरोजाबाद|इटावा|मैनपुरी|कन्नौज|शाहजहांपुर|लखीमपुर|सीतापुर|हरदोई|उन्नाव|बाराबंकी|फैजाबाद|मिर्जापुर|जौनपुर|गाजीपुर|देवरिया|कुशीनगर|महाराजगंज|संभल|बदायूं|बिजनौर|मुजफ्फरनगर|शामली|बागपत|हापुड़|बुलंदशहर|एटा|कासगंज|हाथरस|ललितपुर|महोबा|बांदा|चित्रकूट|फतेहपुर|प्रतापगढ़|कौशांबी|भदोही|सोनभद्र|चंदौली|योगी|आदित्यनाथ|अखिलेश|मायावती|केशव (प्रसाद )?मौर्य|ब्रजेश पाठक|राजभर|आजम खान|डिंपल|शिवपाल|अजय राय|चंद्रशेखर|अनुप्रिया|जयंत चौधरी|समाजवादी|सपा\b|बसपा|रालोद|सुभासपा|विधानसभा चुनाव 2027|यूपी चुनाव|Uttar Pradesh|Lucknow|Ayodhya|Varanasi|Prayagraj|Kanpur|Meerut|Gorakhpur|\bAgra\b|Mathura|Bareilly|Aligarh|Ghaziabad|Noida|Moradabad|Saharanpur|Jhansi|\bRampur\b|Azamgarh|Adityanath|Akhilesh|Mayawati|Samajwadi|Azam Khan|Keshav (?:Prasad )?Maurya|Brajesh Pathak)/

export function bulletinPrompt(clips: BulletinClip[], note = '', articles: BulletinClip[] = []): { system: string; user: string } {
  const list = clips.map((c) => `${c.id}: ${c.title}${c.text ? ` | ${c.text.replace(/\s+/g, ' ').slice(0, 400)}` : ''}`).join('\n')
  const alist = articles.map((c) => `${c.id}: ${c.title}${c.text ? ` | ${c.text.replace(/\s+/g, ' ').slice(0, 600)}` : ''}`).join('\n')
  return {
    system: [
      'You are the editor of a Hindi TV news bulletin about Uttar Pradesh. You write only from the clips given; you never add facts.',
      `Pick ${MIN_STORIES} to ${MAX_STORIES} clips that are ABOUT UTTAR PRADESH: something that happened in UP, or UP politics, UP leaders, UP government, the UP assembly elections. Judge by what the clip says, not by any tag. Leave out stories from other states (Assam, Kashmir, Bihar, Punjab …) and national stories with no UP side. Each pick a different story from a DIFFERENT speaker: never two clips of one person or of one press meet, even on different topics (the 31 Dec sample had two stories each of two speakers and read as repetitive); most important first (elections and politics, then government decisions, then other UP news). If fewer than ${MIN_STORIES} clips are about UP, pick only those.`,
      'For each pick write:',
      '- "headline": a Hindi headline of at most 9 words, plain and factual.',
      '- "speaker": the name of the person speaking in the clip, as written in the clip\'s text; "" if no one is named.',
      '- "post": that person\'s post or party as written in the clip\'s text (for example "सपा अध्यक्ष", "उपमुख्यमंत्री, उत्तर प्रदेश"); "" if not given.',
      '- "place": the district or city where it happened, as the source names it (for example "मुरादाबाद"); "" if not named.',
      '- "points": 2 or 3 key points for the screen, each at most 9 Hindi words, in the order the script says them, only facts in the source.',
      '- "quote": the speaker\'s most telling words COPIED EXACTLY from the clip\'s headline or text (at most 14 words, no quote marks); "" if the source gives none.',
      '- "script": what a TV narrator reads before the clip, 45 to 80 Hindi words, in three parts: what happened (where, when if given), who said what (in your words, short), and why it matters for people in UP. Use ONLY names, places, numbers and claims in that clip\'s headline and text. The "why it matters" part may only explain plainly, never add a fact, a number, a date or an opinion. No agency name, no "AI", no exaggeration, no insult. The narrator reads digits badly after a decimal point, so write a number with a decimal point in Hindi words as it is said (91.76 प्रतिशत → इक्यानवे दशमलव सात छह प्रतिशत), and abbreviations read letter by letter with hyphens (पीआरवी → पी-आर-वी); years and whole numbers stay in digits.',
      ...(note ? [`An earlier version of this bulletin was rejected by the producer for these reasons, so choose and write differently: ${note.replace(/\s+/g, ' ').slice(0, 500)}`] : []),
      'Also write:',
      '- "rundown": the ids of the 3 or 4 biggest picks, in order.',
      '- "intro": a short welcome of at most 16 Hindi words, starting "नमस्कार।" (the headlines are read after it, so name no story).',
      '- "outro": a short Hindi question to the viewer, at most 10 words.',
      ...(alist ? [`ARTICLES are the channel's own published UP stories (ids starting "a"). Use clips first. Only if fewer than ${MIN_STORIES} clips qualify, add up to ${MAX_BRIEFS} ARTICLES to reach ${MIN_STORIES}, each a different story from every clip; for those, speaker and quote are "" unless the article names who said what, and the script uses only the article's facts.`] : []),
      'Answer JSON only: {"stories":[{"id":"","headline":"","place":"","speaker":"","post":"","points":[""],"quote":"","script":""}],"rundown":[""],"intro":"","outro":""}.',
    ].join('\n'),
    user: `Clips (id: headline | text):\n${list}${alist ? `\n\nARTICLES (id: headline | text):\n${alist}` : ''}`,
  }
}

const clean = (s: unknown) => (typeof s === 'string' ? s.replace(/\s+/g, ' ').trim() : '')
const words = (s: string) => s.split(' ').filter(Boolean).length
const hindi = (s: string, most: number) => !!s && s.length <= most && DEV.test(s) && !BAD.test(s)

/** Text folded for comparing a quote with its source: no nukta, no punctuation, single spaces. */
export const fold = (t: string) => t.replace(/\u093c/g, '').replace(/[“”"'‘’.,!?।:;()\-–—]/g, ' ').replace(/\s+/g, ' ').trim()

/** The model's plan, checked: known ids, UP stories only (by the source's own words), scripts of the right length, clean text,
 * quotes that the source really has, at most MAX_BRIEFS graphics stories and never more of them than needed. */
export function checkBulletin(raw: unknown, clips: BulletinClip[], articles: BulletinClip[] = [], limits: BulletinLimits = EVENING): BulletinPlan | null {
  const v = raw as { stories?: unknown; rundown?: unknown; intro?: unknown; outro?: unknown }
  const byId = new Map([...clips, ...articles].map((c) => [c.id, c]))
  const seen = new Set<string>()
  const picked: BulletinStory[] = []
  for (const s of Array.isArray(v?.stories) ? v.stories : []) {
    const r = s as Record<string, unknown>
    const id = String(r?.id ?? '')
    const src = byId.get(id)
    if (!src || seen.has(id)) continue
    const kind = BRIEF_ID.test(id) && articles.some((a) => a.id === id) ? 'brief' : 'clip'
    const source = `${src.title}\n${src.text ?? ''}`
    const points = (Array.isArray(r.points) ? r.points : []).map(clean).filter((p) => hindi(p, 70) && words(p) <= 11).slice(0, 3)
    let quote = clean(r.quote).replace(/^["“]|["”]$/g, '')
    if (!quote || words(quote) > 16 || !hindi(quote, 120) || !fold(source).includes(fold(quote))) quote = ''
    const place = clean(r.place)
    const st: BulletinStory = { id, kind, headline: clean(r.headline), speaker: clean(r.speaker), post: clean(r.post), script: clean(r.script),
      points, quote, place: hindi(place, 40) ? place : '' }
    if (!hindi(st.headline, 80) || !hindi(st.script, 700)) continue
    const n = words(st.script)
    if (n < limits.words[0] || n > limits.words[1]) continue
    if (!UP_WORDS.test(source)) continue
    if (st.speaker.length > 60 || st.post.length > 80 || BAD.test(st.speaker) || BAD.test(st.post)) { st.speaker = ''; st.post = '' }
    if (!st.speaker) st.quote = ''
    seen.add(id)
    picked.push(st)
  }
  const fromClips = picked.filter((s) => s.kind === 'clip').slice(0, limits.max)
  const need = Math.max(0, limits.min - fromClips.length)
  // The evening edition puts its few graphics stories last; an edition that mixes them keeps the editor's order.
  let briefs = 0
  const stories = limits.briefsOnlyToFill
    ? [...fromClips, ...picked.filter((s) => s.kind === 'brief').slice(0, Math.min(limits.briefs, need))]
    : picked.filter((s) => s.kind === 'clip' || ++briefs <= limits.briefs).slice(0, limits.max)
  if (stories.length < limits.min) return null
  const ids = new Set(stories.filter((s) => s.kind === 'clip').map((s) => s.id))
  const rundown = (Array.isArray(v?.rundown) ? v.rundown.map(String) : []).filter((id) => ids.has(id)).slice(0, 4)
  const intro = clean(v?.intro)
  const outro = clean(v?.outro)
  return {
    stories,
    rundown: rundown.length >= 3 ? rundown : fromClips.slice(0, 3).map((s) => s.id),
    intro: hindi(intro, 160) && words(intro) <= 20 ? intro : '',
    outro: hindi(outro, 80) ? outro : '',
  }
}

/** The second call: is every fact in each story's script (and the welcome) stated in that story's clip? */
export function bulletinFactPrompt(plan: BulletinPlan, clips: BulletinClip[], articles: BulletinClip[] = []): { system: string; user: string } {
  const byId = new Map([...clips, ...articles].map((c) => [c.id, c]))
  const items = plan.stories.map((s, i) => {
    const c = byId.get(s.id)
    return `${i}: SOURCE: ${c?.title ?? ''}${c?.text ? ` | ${c.text.replace(/\s+/g, ' ').slice(0, 700)}` : ''}\n   SCRIPT: ${s.script}\n   POINTS: ${s.points.join(' / ')}\n   SPEAKER: ${s.speaker} (${s.post})`
  }).join('\n')
  return {
    system: 'You check a Hindi news bulletin. For each numbered item, answer true only if every fact in its SCRIPT and POINTS (who, what, where, any number or date) and its SPEAKER and post are stated in its SOURCE; plain explanation of why it matters is fine if it adds no fact. A number written in Hindi words is the same as the number in digits. Answer JSON only: {"supported": [true, false, ...]} with one value per item, in order.',
    user: items,
  }
}

/** Drops the stories the check did not support, and the rundown entries and welcome that named them. */
export function applyBulletinFacts(plan: BulletinPlan, raw: unknown, limits: BulletinLimits = EVENING): BulletinPlan | null {
  const sup = Array.isArray((raw as { supported?: unknown })?.supported) ? (raw as { supported: unknown[] }).supported : []
  const stories = plan.stories.filter((_, i) => sup[i] === true)
  if (stories.length < limits.min) return null
  const ids = new Set(stories.map((s) => s.id))
  const rundown = plan.rundown.filter((id) => ids.has(id))
  const lostRundown = rundown.length !== plan.rundown.length
  return { ...plan, stories, rundown: rundown.length >= 3 ? rundown : stories.slice(0, 3).map((s) => s.id), intro: lostRundown ? '' : plan.intro }
}
