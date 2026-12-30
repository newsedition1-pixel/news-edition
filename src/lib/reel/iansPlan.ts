/**
 * IANS news packages (30 Dec 2026 growth plan, owner "haan krdo"): a short of 40-55 seconds made only of IANS's own clips and
 * NewsEdition graphics, never a voice-over or new claims.
 *   - "aamne-saamne" (late morning and early evening): two or three clips of the same story with different speakers, e.g. the SP
 *     and the BJP on the same alliance talk, opened by a question and closed by "आप किसके साथ हैं?".
 *   - "roundup" (9:30 PM IST, "आज UP में क्या हुआ"): the day's four biggest UP clips, one after another.
 * The model only chooses clips from the list and writes a hook question and a closing question; this module builds its prompt
 * and checks its answer (pure, unit-tested).
 */
export type IansPlanKind = 'pair' | 'roundup'

export interface IansPlanClip {
  id: string
  title: string
  text?: string
}

export interface IansPlan {
  ids: string[]
  hook: string
  outro: string
}

const DEV = /[\u0900-\u097F]/
/** Words that would make a hook a claim of our own, or an incitement, rather than a question about what was said. */
const BAD = /(साबित|सच्चाई|झूठा|गद्दार|देशद्रोही|मार\s*डाल|खत्म\s*कर\s*दो|IANS|AI\b)/i

export function planPrompt(kind: IansPlanKind, clips: IansPlanClip[]): { system: string; user: string } {
  const list = clips.map((c) => `${c.id}: ${c.title}${c.text ? ` | ${c.text.replace(/\s+/g, ' ').slice(0, 220)}` : ''}`).join('\n')
  const want = kind === 'pair'
    ? 'Pick 2 or 3 clips that are about the SAME story or dispute and have DIFFERENT speakers (ideally opposite sides, e.g. SP and BJP). Prefer Uttar Pradesh politics. If no such group exists, answer {"ids":[]}.'
    : 'Pick the 4 biggest clips of the day for a viewer in Uttar Pradesh (UP politics first, then big national news), most important first, each a different story.'
  return {
    system: [
      'You plan a short Hindi news video for NewsEdition made only of video clips of people speaking. You do not add facts.',
      want,
      'Write "hook": a Hindi question of at most 9 words that makes a viewer stop scrolling, built only from what the chosen clips say (for example "सपा-कांग्रेस गठबंधन पर किसने क्या कहा?"). No claim of your own, no insult, no exaggeration, no name of a news agency.',
      `Write "outro": ${kind === 'pair' ? 'a short Hindi question asking whose side the viewer is on (for example "आप किसकी बात से सहमत हैं?")' : 'a short Hindi question asking which story the viewer cares about most (for example "आपके लिए आज की सबसे बड़ी खबर कौन सी है?")'}, at most 9 words.`,
      'Answer JSON only: {"ids": ["..."], "hook": "...", "outro": "..."}.',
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
  const [min, max] = kind === 'pair' ? [2, 3] : [3, 4]
  if (ids.length < min) return null
  const hook = clean(v?.hook)
  const outro = clean(v?.outro)
  for (const s of [hook, outro]) if (!s || s.length > 70 || !DEV.test(s) || BAD.test(s)) return null
  return { ids: ids.slice(0, max), hook, outro }
}
