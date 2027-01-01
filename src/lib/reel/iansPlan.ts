/**
 * IANS news packages (30 Dec 2026 growth plan, owner "haan krdo"): a short of 40-55 seconds made only of IANS's own clips and
 * NewsEdition graphics, never a voice-over or new claims.
 *   - "aamne-saamne" (late morning and early evening): two or three clips of the same story with different speakers, e.g. the SP
 *     and the BJP on the same alliance talk, opened by a question and closed by "आप किसके साथ हैं?".
 *   - "roundup" (9:30 PM IST, "आज UP में क्या हुआ"): the day's four biggest UP clips, one after another.
 * The model only chooses clips from the list and writes a hook question and a closing question; this module builds its prompt
 * and checks its answer (pure, unit-tested).
 *
 * Voice-over (owner 31 Dec 2026, format of the 29 Dec Sheikh Hasina Short, "tum CEO ho tum dekho ... mujhe to sirf high growth
 * chahiye"): the plan also carries "intro", one or two Hindi sentences a narrator reads over IANS's own pictures before the first
 * clip (what happened, who said it), and "links", one short line before each later clip ("वहीं भाजपा के ... ने कहा"). They may
 * only restate what the clips' headlines and texts say; a second call checks every line against them, and an unsupported line
 * is dropped (the package then goes without it).
 *
 * Daily UP bulletin (owner 31 Dec 2026, YouTube monetization plan, "Taiyaar karo"): kind "bulletin" picks 5 to 10 of the day's
 * clips for one long 16:9 Hindi video (about 8 to 15 minutes, ians/bulletin.mjs), each a different story, UP first. The same
 * hook, intro, links and outro, so a narrator introduces every clip (YouTube does not pay for clips strung together with no
 * narrative of our own). Since v2 (1 Jan 2027) the route sends kind "bulletin" to lib/reel/bulletinPlan.ts instead, so the
 * bulletin branch here is not used.
 *
 * Quality gate (owner 1 Jan 2027): "roundup" is named "आज UP में क्या हुआ", so it takes stories of Uttar Pradesh only, each
 * from another speaker (on 31 Dec three of its four clips were the Assam chief minister's); "top" ("बड़ी खबरें") takes the biggest
 * stories from anywhere when there are too few. A version that failed the check comes back with `note`: why, so the next one differs.
 */
export type IansPlanKind = 'pair' | 'roundup' | 'top' | 'bulletin'

/** How many clips a plan of each kind takes. */
export const PLAN_CLIPS: Record<IansPlanKind, [number, number]> = { pair: [2, 3], roundup: [3, 4], top: [3, 4], bulletin: [5, 10] }

export interface IansPlanClip {
  id: string
  title: string
  text?: string
}

export interface IansPlan {
  ids: string[]
  hook: string
  outro: string
  /** Narrator's opening (Hindi), or '' when none passed the checks. */
  intro: string
  /** One narrator line before each clip after the first (same order as ids.slice(1)); '' = no line for that clip. */
  links: string[]
}

const DEV = /[\u0900-\u097F]/
/** Words that would make a hook a claim of our own, or an incitement, rather than a question about what was said. */
const BAD = /(साबित|सच्चाई|झूठा|गद्दार|देशद्रोही|मार\s*डाल|खत्म\s*कर\s*दो|IANS|AI\b)/i

export function planPrompt(kind: IansPlanKind, clips: IansPlanClip[], note = ''): { system: string; user: string } {
  const list = clips.map((c) => `${c.id}: ${c.title}${c.text ? ` | ${c.text.replace(/\s+/g, ' ').slice(0, 220)}` : ''}`).join('\n')
  const want = kind === 'pair'
    ? 'Pick 2 or 3 clips that are about the SAME story or dispute and have DIFFERENT speakers (ideally opposite sides, e.g. SP and BJP). Prefer Uttar Pradesh politics. If no such group exists, answer {"ids":[]}.'
    : kind === 'bulletin'
      ? 'This is the evening UP news bulletin, a long video. Pick 5 to 10 clips, each a DIFFERENT story, for a viewer in Uttar Pradesh: UP politics and the assembly elections first, then other big UP news, then at most 2 big national stories; most important first. Leave out near-duplicates of the same statement.'
      : kind === 'roundup'
        ? 'Pick the 3 or 4 biggest stories of the day of UTTAR PRADESH ONLY, most important first, each a different story. A clip belongs only when the event happened in UP, or its speaker is a UP leader or official speaking about UP. A leader of another state (for example the Assam chief minister), or weather or events elsewhere, does NOT belong, even when a UP leader is named in it. Every clip from a DIFFERENT speaker: never two clips of one person or of one press meet, even on different topics. If fewer than 3 clips belong, answer {"ids":[]}.'
        : 'Pick the 3 or 4 biggest stories of the day for a viewer in north India, most important first, each a different story from a DIFFERENT speaker: never two clips of one person or of one press meet, even on different topics. Prefer clips in which somebody says something or something happens over slogans and lists of names. If fewer than 3 clips belong, answer {"ids":[]}.'
  return {
    system: [
      'You plan a short Hindi news video for NewsEdition made only of video clips of people speaking. You do not add facts.',
      want,
      'Write "hook": a Hindi question of at most 9 words that makes a viewer stop scrolling, built only from what the chosen clips say (for example "सपा-कांग्रेस गठबंधन पर किसने क्या कहा?"). No claim of your own, no insult, no exaggeration, no name of a news agency.',
      `Write "outro": ${kind === 'pair' ? 'a short Hindi question asking whose side the viewer is on (for example "आप किसकी बात से सहमत हैं?")' : 'a short Hindi question asking which story the viewer cares about most (for example "आपके लिए आज की सबसे बड़ी खबर कौन सी है?")'}, at most 9 words.`,
      kind === 'bulletin'
        ? 'Write "intro": what a TV news narrator says at the start of the bulletin: two or three short Hindi sentences, at most 40 words, naming the two or three biggest stories ahead, using ONLY facts in the chosen clips\' headlines and texts. No opinion, no number or date that is not in them, no agency name, no "AI".'
        : 'Write "intro": what a TV news narrator says over the pictures before the first clip: one or two short Hindi sentences, at most 30 words, saying what happened and who spoke, using ONLY facts in the chosen clips\' headlines and texts (names, places, what was said). No opinion, no number or date that is not in them, no agency name, no "AI".',
      `Write "links": a list with one short Hindi line (at most ${kind === 'bulletin' ? 16 : 12} words) for each chosen clip after the first, in the same order, that introduces that clip's story and speaker the way a narrator does (${kind === 'pair' ? 'for example "वहीं भाजपा के केशव मौर्य ने इस पर पलटवार किया।"' : kind === 'bulletin' ? 'for example "अब बात लखनऊ की, जहां अखिलेश यादव ने गठबंधन पर बयान दिया।"' : 'for example "दूसरी बड़ी ख़बर लखनऊ से।"'}), again only from facts in that clip.`,
      ...(note ? [`An earlier version of this video was rejected by the producer for these reasons, so choose and write differently: ${note.replace(/\s+/g, ' ').slice(0, 500)}`] : []),
      'Answer JSON only: {"ids": ["..."], "hook": "...", "outro": "...", "intro": "...", "links": ["..."]}.',
    ].join('\n'),
    user: `Clips (id: headline | text):\n${list}`,
  }
}

const clean = (s: unknown) => (typeof s === 'string' ? s.replace(/\s+/g, ' ').trim() : '')

/** The model's plan, checked: known ids only, the right count, Hindi hook and outro of at most 70 characters, no bad words. */
export function checkPlan(kind: IansPlanKind, raw: unknown, clips: IansPlanClip[]): IansPlan | null {
  const v = raw as { ids?: unknown; hook?: unknown; outro?: unknown }
  const known = new Set(clips.map((c) => c.id))
  const ids = Array.isArray(v?.ids) ? [...new Set(v.ids.map(String).filter((id) => known.has(id)))] : []
  const [min, max] = PLAN_CLIPS[kind]
  if (ids.length < min) return null
  const hook = clean(v?.hook)
  const outro = clean(v?.outro)
  for (const s of [hook, outro]) if (!s || s.length > 70 || !DEV.test(s) || BAD.test(s)) return null
  const kept = ids.slice(0, max)
  const line = (s: unknown, most: number) => { const t = clean(s); return t && t.length <= most && DEV.test(t) && !BAD.test(t) && !/https?:/i.test(t) ? t : '' }
  const intro = line(v && (v as { intro?: unknown }).intro, kind === 'bulletin' ? 300 : 220)
  const rawLinks = Array.isArray((v as { links?: unknown })?.links) ? ((v as { links: unknown[] }).links) : []
  const links = kept.slice(1).map((_, i) => line(rawLinks[i], kind === 'bulletin' ? 120 : 90))
  return { ids: kept, hook, outro, intro, links }
}

/**
 * Why checkPlan gave no plan, for the run log (31 Dec 2026: the 5:30 PM package was skipped and the log could not tell a model
 * that found no same-story pair from a model that did not answer). "no-group" means the model answered {"ids":[]}.
 */
export type PlanSkip = 'ai-no-answer' | 'no-group' | 'too-few-clips-chosen' | 'hook-or-outro-failed-checks'
export function planSkip(kind: IansPlanKind, raw: unknown, clips: IansPlanClip[]): PlanSkip {
  if (raw == null || typeof raw !== 'object') return 'ai-no-answer'
  const v = raw as { ids?: unknown }
  if (!Array.isArray(v.ids) || v.ids.length === 0) return 'no-group'
  const known = new Set(clips.map((c) => c.id))
  if (new Set(v.ids.map(String).filter((id) => known.has(id))).size < PLAN_CLIPS[kind][0]) return 'too-few-clips-chosen'
  return 'hook-or-outro-failed-checks'
}

/** The second call: is every fact in each narrator line stated in the chosen clips? */
export function factPrompt(plan: IansPlan, clips: IansPlanClip[]): { system: string; user: string } {
  const byId = new Map(clips.map((c) => [c.id, c]))
  const src = plan.ids.map((id) => byId.get(id)).filter(Boolean).map((c) => `- ${c!.title}${c!.text ? ` | ${c!.text.replace(/\s+/g, ' ').slice(0, 300)}` : ''}`).join('\n')
  const lines = [plan.intro, ...plan.links].map((l, i) => `${i}: ${l || '(none)'}`).join('\n')
  return {
    system: 'You check a Hindi news narration. For each numbered line, answer true only if every fact in it (who, what, where, any number) is stated in the source clips; a line that is "(none)" is false. Answer JSON only: {"supported": [true, false, ...]} with one value per line, in order.',
    user: `Source clips:\n${src}\n\nLines:\n${lines}`,
  }
}

/** Keeps only the narrator lines the check marked as supported. */
export function applyFacts(plan: IansPlan, raw: unknown): IansPlan {
  const sup = Array.isArray((raw as { supported?: unknown })?.supported) ? (raw as { supported: unknown[] }).supported : []
  return { ...plan, intro: sup[0] === true ? plan.intro : '', links: plan.links.map((l, i) => (sup[i + 1] === true ? l : '')) }
}
