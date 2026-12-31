/**
 * YouTube graphic-visuals filter (31 Dec 2026). The channel got a Community Guidelines warning for "Violent or graphic content"
 * (a 0:36 video removed); one more removal within 90 days is a strike, and a strike stops all uploads for a week. Owner 31 Dec
 * 2026: "Theek hai, filter lagao".
 *
 * Before any upload to YouTube, the workflow sends a few frames of the video with its title and text to the site
 * (/api/reel-post/graphic-check). A vision model says whether the frames show blood, injured people, dead bodies or clear physical
 * violence. Graphic or unsure: the video does not go to YouTube (Facebook, Instagram and X still get it as before). Crime or
 * accident news itself is not blocked, only graphic pictures. Repository variable YT_GRAPHIC_FILTER=off turns the check off.
 * Pure and unit-tested; the route does the network part.
 */

export const GRAPHIC_LOG_KEY = 'ytGraphicLog'
export const MAX_FRAMES = 8
/** A frame is a small JPEG (about 512 px on its long side); base64 makes it a third bigger. */
export const MAX_FRAME_BYTES = 400 * 1024

/**
 * Words in a headline or text that suggest the pictures may show violence or injury. They never block a video by themselves;
 * they only make the workflow look at more frames and tell the model to look closely.
 */
const HINTS: RegExp[] = [
  /खून|ख़ून|लहूलुहान|लहू लुहान|खूनी|रक्त/,
  /शव|लाश|मृतक|मौत|मरे|मारे गए|मौके पर मौत|जिंदा जल/,
  /घायल|जख्मी|ज़ख़्मी|जख़्मी|चोट/,
  /पिटाई|पीटा|पीट-पीट|पीटते|मारपीट|मार-पीट|लाठीचार्ज|लाठी चार्ज|लाठी-डंडे|डंडों से|थप्पड़|बेरहमी/,
  /हत्या|कत्ल|क़त्ल|गोली मार|गोलीबारी|फायरिंग|चाकू|चाकूबाजी|तलवार|हमला|हमले/,
  /हादसा|हादसे|दुर्घटना|टक्कर|विस्फोट|धमाका|ब्लास्ट|आग में/,
  /\b(blood|bloody|injured|wounded|dead|body|bodies|corpse|killed|murder|stabb|shot|firing|lathi ?charge|thrashed|beaten|assault|lynch|accident|crash|blast|explosion)/i,
]

/** The hint words found in a title and text (at most 6, for the log). */
export function graphicHints(text: string): string[] {
  const t = String(text ?? '')
  const out: string[] = []
  for (const re of HINTS) {
    const m = t.match(re)
    if (m) out.push(m[0].trim())
  }
  return out.slice(0, 6)
}

export function buildGraphicSystemPrompt(): string {
  return [
    'You check video frames for a Hindi news channel before it uploads them to YouTube. YouTube removes news videos that show graphic violence, and one more removal will stop the channel.',
    'You get several frames of one short news video and its headline. Decide whether ANY frame shows one of these:',
    '1. Blood: visible blood on people, clothes, the ground, vehicles or weapons, including blood stains and pools.',
    '2. Injured people: open wounds, bleeding, visibly broken limbs, burns, injured or unconscious people lying hurt, people being carried bleeding.',
    '3. Dead bodies: a body or body parts, visible or covered with a sheet or shroud at a scene, a body in a vehicle, on a road, in water or on a stretcher.',
    '4. Physical violence happening: people being beaten, kicked, slapped, dragged or attacked; police hitting people with sticks (lathicharge) in close view; a gun, knife or other weapon being used on a person; a mob attacking someone.',
    'These are NOT graphic on their own: leaders or officials speaking; reporters; police standing, walking or guarding; crowds and protests where nobody is being hit; damaged or burnt vehicles and buildings with no hurt person or blood visible; hospital or ambulance exteriors; patients sitting or talking normally; courtrooms; maps, text graphics and still portraits; a weapon shown on a table as evidence.',
    'Look closely at small details (red stains, a covered shape on the ground, a person lying still). If a frame might show one of the four items but you cannot be sure, answer unsure.',
    'Reply with JSON only: {"graphic": true|false, "unsure": true|false, "frames": [numbers of the frames that show it, starting at 1], "reason": "a few English words: what you saw"}.',
  ].join('\n')
}

export function buildGraphicUserText(title: string, hints: string[], frameCount: number): string {
  const lines = [`Headline: ${String(title ?? '').slice(0, 200) || '(none)'}`, `Frames: ${frameCount}, in order through the video.`]
  if (hints.length) lines.push(`The text mentions: ${hints.join(', ')}. The story may involve violence or injury, so check every frame carefully.`)
  return lines.join('\n')
}

export interface GraphicVerdict {
  graphic: boolean
  unsure: boolean
  frames: number[]
  reason: string
}

/** The model's JSON answer, or null when it cannot be read. */
export function parseGraphicVerdict(raw: unknown): GraphicVerdict | null {
  if (typeof raw !== 'string') return null
  let v: unknown
  try {
    v = JSON.parse(raw.trim().replace(/^```(?:json)?\s*|\s*```$/g, ''))
  } catch {
    return null
  }
  if (!v || typeof v !== 'object') return null
  const o = v as Record<string, unknown>
  if (typeof o.graphic !== 'boolean') return null
  return {
    graphic: o.graphic,
    unsure: o.unsure === true,
    frames: Array.isArray(o.frames) ? o.frames.filter((n): n is number => typeof n === 'number' && Number.isFinite(n)).slice(0, MAX_FRAMES) : [],
    reason: typeof o.reason === 'string' ? o.reason.slice(0, 200) : '',
  }
}

/** Graphic or unsure: keep it off YouTube. */
export const keepOffYoutube = (v: GraphicVerdict): boolean => v.graphic || v.unsure

/** Reads and checks the frames a workflow sent: base64 JPEGs, 1 to MAX_FRAMES, each at most MAX_FRAME_BYTES. */
export function readFrames(raw: unknown): string[] | null {
  if (!Array.isArray(raw) || raw.length < 1 || raw.length > MAX_FRAMES) return null
  const out: string[] = []
  for (const f of raw) {
    if (typeof f !== 'string' || !/^[A-Za-z0-9+/=\s]+$/.test(f)) return null
    const bytes = Buffer.from(f, 'base64')
    if (bytes.length < 500 || bytes.length > MAX_FRAME_BYTES) return null
    if (bytes[0] !== 0xff || bytes[1] !== 0xd8) return null // JPEG
    out.push(f.replace(/\s+/g, ''))
  }
  return out
}

export interface GraphicLogEntry {
  at: string
  /** Which workflow asked: ians, ians-package, newsroom, reel… */
  source: string
  title: string
  /** graphic | unsure | check failed */
  verdict: string
  reason: string
}

export function parseGraphicLog(raw: string | null): GraphicLogEntry[] {
  if (!raw) return []
  try {
    const v = JSON.parse(raw) as unknown
    return Array.isArray(v) ? v.filter((e): e is GraphicLogEntry => !!e && typeof e.at === 'string' && typeof e.title === 'string' && typeof e.verdict === 'string') : []
  } catch {
    return []
  }
}

/** The log with this skip added (newest first, at most 50 entries). */
export function addGraphicEntry(log: GraphicLogEntry[], entry: GraphicLogEntry): GraphicLogEntry[] {
  return [
    { at: entry.at, source: String(entry.source ?? '').slice(0, 30), title: String(entry.title ?? '').slice(0, 140), verdict: entry.verdict.slice(0, 20), reason: String(entry.reason ?? '').slice(0, 200) },
    ...log,
  ].slice(0, 50)
}
