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
  headline: string
  speaker: string
  post: string
  script: string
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

const DEV = /[\u0900-\u097F]/
const BAD = /(साबित|सच्चाई|झूठा|गद्दार|देशद्रोही|मार\s*डाल|खत्म\s*कर\s*दो|IANS|आईएएनएस|एजेंसी|AI\b|https?:)/i
/** Places, parties and leaders that tie a story to Uttar Pradesh (a check on top of the model's own judgement). */
export const UP_WORDS = /(उत्तर प्रदेश|यूपी|\bUP\b|लखनऊ|अयोध्या|वाराणसी|काशी|प्रयागराज|कानपुर|मेरठ|गोरखपुर|आगरा|मथुरा|बरेली|अलीगढ़|गाजियाबाद|ग़ाज़ियाबाद|नोएडा|मुरादाबाद|सहारनपुर|झांसी|रामपुर|आजमगढ़|बलिया|गोंडा|बस्ती|अमेठी|रायबरेली|सुल्तानपुर|फिरोजाबाद|इटावा|मैनपुरी|कन्नौज|शाहजहांपुर|लखीमपुर|सीतापुर|हरदोई|उन्नाव|बाराबंकी|फैजाबाद|मिर्जापुर|जौनपुर|गाजीपुर|देवरिया|कुशीनगर|महाराजगंज|संभल|बदायूं|बिजनौर|मुजफ्फरनगर|शामली|बागपत|हापुड़|बुलंदशहर|एटा|कासगंज|हाथरस|ललितपुर|महोबा|बांदा|चित्रकूट|फतेहपुर|प्रतापगढ़|कौशांबी|भदोही|सोनभद्र|चंदौली|योगी|आदित्यनाथ|अखिलेश|मायावती|केशव (प्रसाद )?मौर्य|ब्रजेश पाठक|राजभर|आजम खान|डिंपल|शिवपाल|अजय राय|चंद्रशेखर|अनुप्रिया|जयंत चौधरी|समाजवादी|सपा\b|बसपा|रालोद|सुभासपा|विधानसभा चुनाव 2027|यूपी चुनाव)/

export function bulletinPrompt(clips: BulletinClip[], note = ''): { system: string; user: string } {
  const list = clips.map((c) => `${c.id}: ${c.title}${c.text ? ` | ${c.text.replace(/\s+/g, ' ').slice(0, 400)}` : ''}`).join('\n')
  return {
    system: [
      'You are the editor of a Hindi TV news bulletin about Uttar Pradesh. You write only from the clips given; you never add facts.',
      `Pick ${MIN_STORIES} to ${MAX_STORIES} clips that are ABOUT UTTAR PRADESH: something that happened in UP, or UP politics, UP leaders, UP government, the UP assembly elections. Judge by what the clip says, not by any tag. Leave out stories from other states (Assam, Kashmir, Bihar, Punjab …) and national stories with no UP side. Each pick a different story from a DIFFERENT speaker: never two clips of one person or of one press meet, even on different topics (the 31 Dec sample had two stories each of two speakers and read as repetitive); most important first (elections and politics, then government decisions, then other UP news). If fewer than ${MIN_STORIES} clips are about UP, pick only those.`,
      'For each pick write:',
      '- "headline": a Hindi headline of at most 9 words, plain and factual.',
      '- "speaker": the name of the person speaking in the clip, as written in the clip\'s text; "" if no one is named.',
      '- "post": that person\'s post or party as written in the clip\'s text (for example "सपा अध्यक्ष", "उपमुख्यमंत्री, उत्तर प्रदेश"); "" if not given.',
      '- "script": what a TV narrator reads before the clip, 45 to 80 Hindi words, in three parts: what happened (where, when if given), who said what (in your words, short), and why it matters for people in UP. Use ONLY names, places, numbers and claims in that clip\'s headline and text. The "why it matters" part may only explain plainly, never add a fact, a number, a date or an opinion. No agency name, no "AI", no exaggeration, no insult.',
      ...(note ? [`An earlier version of this bulletin was rejected by the producer for these reasons, so choose and write differently: ${note.replace(/\s+/g, ' ').slice(0, 500)}`] : []),
      'Also write:',
      '- "rundown": the ids of the 3 or 4 biggest picks, in order.',
      '- "intro": the welcome, 25 to 45 Hindi words, starting "नमस्कार।", naming only the rundown stories.',
      '- "outro": a short Hindi question to the viewer, at most 10 words.',
      'Answer JSON only: {"stories":[{"id":"","headline":"","speaker":"","post":"","script":""}],"rundown":[""],"intro":"","outro":""}.',
    ].join('\n'),
    user: `Clips (id: headline | text):\n${list}`,
  }
}

const clean = (s: unknown) => (typeof s === 'string' ? s.replace(/\s+/g, ' ').trim() : '')
const words = (s: string) => s.split(' ').filter(Boolean).length
const hindi = (s: string, most: number) => !!s && s.length <= most && DEV.test(s) && !BAD.test(s)

/** The model's plan, checked: known ids, UP stories only (by the clip's own words), scripts of the right length, clean text. */
export function checkBulletin(raw: unknown, clips: BulletinClip[]): BulletinPlan | null {
  const v = raw as { stories?: unknown; rundown?: unknown; intro?: unknown; outro?: unknown }
  const byId = new Map(clips.map((c) => [c.id, c]))
  const seen = new Set<string>()
  const stories: BulletinStory[] = []
  for (const s of Array.isArray(v?.stories) ? v.stories : []) {
    const r = s as Record<string, unknown>
    const id = String(r?.id ?? '')
    const clip = byId.get(id)
    if (!clip || seen.has(id)) continue
    const st: BulletinStory = { id, headline: clean(r.headline), speaker: clean(r.speaker), post: clean(r.post), script: clean(r.script) }
    if (!hindi(st.headline, 80) || !hindi(st.script, 700)) continue
    const n = words(st.script)
    if (n < 35 || n > 95) continue
    if (!UP_WORDS.test(`${clip.title}\n${clip.text ?? ''}`)) continue
    if (st.speaker.length > 60 || st.post.length > 80 || BAD.test(st.speaker) || BAD.test(st.post)) { st.speaker = ''; st.post = '' }
    seen.add(id)
    stories.push(st)
    if (stories.length === MAX_STORIES) break
  }
  if (stories.length < MIN_STORIES) return null
  const ids = new Set(stories.map((s) => s.id))
  const rundown = (Array.isArray(v?.rundown) ? v.rundown.map(String) : []).filter((id) => ids.has(id)).slice(0, 4)
  const intro = clean(v?.intro)
  const outro = clean(v?.outro)
  return {
    stories,
    rundown: rundown.length >= 3 ? rundown : stories.slice(0, 3).map((s) => s.id),
    intro: hindi(intro, 400) && words(intro) <= 55 ? intro : '',
    outro: hindi(outro, 80) ? outro : '',
  }
}

/** The second call: is every fact in each story's script (and the welcome) stated in that story's clip? */
export function bulletinFactPrompt(plan: BulletinPlan, clips: BulletinClip[]): { system: string; user: string } {
  const byId = new Map(clips.map((c) => [c.id, c]))
  const items = plan.stories.map((s, i) => {
    const c = byId.get(s.id)
    return `${i}: SOURCE: ${c?.title ?? ''}${c?.text ? ` | ${c.text.replace(/\s+/g, ' ').slice(0, 500)}` : ''}\n   SCRIPT: ${s.script}\n   SPEAKER: ${s.speaker} (${s.post})`
  }).join('\n')
  return {
    system: 'You check a Hindi news bulletin. For each numbered item, answer true only if every fact in its SCRIPT (who, what, where, any number or date) and its SPEAKER and post are stated in its SOURCE; plain explanation of why it matters is fine if it adds no fact. Answer JSON only: {"supported": [true, false, ...]} with one value per item, in order.',
    user: items,
  }
}

/** Drops the stories the check did not support, and the rundown entries and welcome that named them. */
export function applyBulletinFacts(plan: BulletinPlan, raw: unknown): BulletinPlan | null {
  const sup = Array.isArray((raw as { supported?: unknown })?.supported) ? (raw as { supported: unknown[] }).supported : []
  const stories = plan.stories.filter((_, i) => sup[i] === true)
  if (stories.length < MIN_STORIES) return null
  const ids = new Set(stories.map((s) => s.id))
  const rundown = plan.rundown.filter((id) => ids.has(id))
  const lostRundown = rundown.length !== plan.rundown.length
  return { ...plan, stories, rundown: rundown.length >= 3 ? rundown : stories.slice(0, 3).map((s) => s.id), intro: lostRundown ? '' : plan.intro }
}
