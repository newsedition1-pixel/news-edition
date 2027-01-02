import { AGENCY, at, num, str, type Fixes, type Heard, type Measured, type Reason, type Repair, type VideoKind, type VideoMeta } from './qualityPure'

/**
 * The newsroom team that checks every finished video (owner 1 Jan 2027: "tumko ek team banani chahiye ... sabhi k kaam ko dekhke
 * satisfy ho jaao to final output publish kro"). Each desk looks at one thing only and can stop the video with a written reason:
 *   story     the right stories and speakers, the title kept, quotes really spoken
 *   edit      clips start and end on a complete thought, no dead air, nothing said twice
 *   language  narration, on-screen text and burned-in captions are correct, names included
 *   look      framing, layout, readability, pictures that fit the story
 *   final     sees the finished video as a viewer would, and the desks' verdicts; alone gives the pass
 * The final editor is asked only when nobody has stopped the video. A desk that gives no readable answer stops it too.
 *
 * What stops a video (owner 2 Jan 2027: "baar baar checking ka excuse dekr rok dete ho … mujhe high result chahiye", then "Haan, live
 * kar do" to this rule): only a serious fault (KINDS). Until then any desk could stop a video for any remark it called "block", and
 * of 24 videos in a day 6 went out. A serious fault that can be mended (wrong words in captions, a quote nobody says) is
 * mended and only the desks it concerns look again; a small one (plain headline, missing background, a phrase said twice, a dull
 * picture) is mended when a better title is at hand, written down, and never keeps the video back.
 * Pure (prompts, parsing, decision), unit-tested; quality.ts asks the model.
 */
export const DESKS = ['story', 'edit', 'language', 'look', 'final'] as const
export type Desk = (typeof DESKS)[number]

/** The desks before the final editor. A statement card has no story to edit; a text Reel has no clips. */
export function desksFor(kind: VideoKind): Desk[] {
  if (kind === 'card') return ['language', 'look']
  if (kind === 'textcard' || kind === 'xvideo') return ['story', 'language', 'look']
  return ['story', 'edit', 'language', 'look']
}

/** Story and edit read the words; the others see the frames. So does everybody when hardly a word is said, and the story desk when the text on screen tells the story. */
const SEES_FRAMES: ReadonlySet<Desk> = new Set<Desk>(['language', 'look', 'final'])
const SCREEN_TEXT: ReadonlySet<VideoKind> = new Set<VideoKind>(['textcard', 'xvideo', 'package3d', 'package-wide'])
export const needsFrames = (desk: Desk, kind: VideoKind, heard: Heard[]) => SEES_FRAMES.has(desk) || (desk === 'story' && SCREEN_TEXT.has(kind)) || heard.reduce((n, s) => n + s.text.split(/\s+/).filter(Boolean).length, 0) < 25

const FORMAT: Record<VideoKind, string> = {
  clip: 'A single news clip as a vertical Short: one agency video with its own sound, a headline band at the top, Hindi captions and a closing ask. It has no narrator and needs none. A clip of a celebrity, of scenery or of an incident may have no speech; the headline then tells the story, and that is enough when it is clear.',
  package: 'A narrated Hindi news package as a vertical Short: a narrator (voice-over) links two to four real clips or pieces of footage. The narrator must make the story clear to someone who knows nothing about it, and the clips must fit what she says.',
  package3d: 'A narrated Hindi news package as a vertical Short made of 3D graphics, maps, numbers and real photos, with a narrator throughout.',
  'package-wide': 'The 16:9 version of a narrated Hindi news package made of graphics, maps, numbers and real photos.',
  textcard: 'A short vertical text Reel: a headline and a few facts on designed cards, perhaps with a voice-over. Still text pictures are the format, not a fault, and so is an empty lower third, where the app shows its own buttons and caption lie. Its text may be English or Hindi.',
  card: "A statement card: a leader's exact words with the leader's photo, name and post, moving slightly for about 6 seconds with music, perhaps read out. A still picture is the format, not a fault.",
  bulletin: 'A long 16:9 Hindi TV news bulletin of 4 to 14 minutes: opening, headlines, then story after story, each explained by a narrator or presenter with short bytes, name straps and clean cuts.',
  xvideo: 'A short news video for X: a photo, a headline and a few points with music or a voice-over.',
}

/** Captions written by speech-to-text stand on these. */
const CAPTIONED: ReadonlySet<VideoKind> = new Set<VideoKind>(['clip', 'package', 'bulletin'])

/** Every fault has a kind; the kind, not the desk's mood, decides whether it stops the video. */
export const KINDS: Record<string, { serious: boolean; fix?: Repair; say: string }> = {
  fact: { serious: true, say: 'a wrong fact, number, date or place, or the voice, the screen and the source text contradict each other (a number rounded in speech is not wrong)' },
  name: { serious: true, say: 'a wrong name, post or party, or the picture of another person' },
  speaker: { serious: true, say: 'a statement put in the mouth of the wrong person' },
  quote: { serious: true, fix: 'title', say: 'words in quotation marks that nobody says' },
  empty: { serious: true, say: 'no statement and no event at all: only a slogan, a list of names, noise' },
  cut: { serious: true, say: 'a speaker or the narrator is cut off in the middle of a sentence, so the point is lost' },
  sound: { serious: true, say: 'two voices over each other, a long silence, broken sound, talk after the sign-off' },
  picture: { serious: true, say: "a broken, stretched or unreadable picture, a small box with blur on all four sides for most of the video, another outlet's logo or watermark, the flag or colours of India where they do not belong, an AI mouth that does not fit" },
  caption: { serious: true, fix: 'captions', say: 'wrong or meaningless words in the burned-in caption strips' },
  overlap: { serious: true, fix: 'captions', say: 'caption strips lying over other text, so that neither can be read' },
  text: { serious: true, say: 'wrong or meaningless words in any other text on the screen' },
  unsafe: { serious: true, say: 'blood, a badly hurt or dead person, cheerful pictures on a sad story, an accusation told as a proven fact, a victim or a child who can be recognised' },
  title: { serious: false, fix: 'title', say: 'a plain or unfitting title, or one that leaves out a detail or asks what the video does not answer' },
  context: { serious: false, fix: 'title', say: 'missing background: who he answers, where it was, what came before' },
  repeat: { serious: false, say: 'a photo, a card or a phrase that comes twice' },
  dull: { serious: false, say: 'slow, flat, few pictures, many text cards' },
  layout: { serious: false, say: 'empty space, crowding, small text that can still be read' },
  style: { serious: false, say: 'clumsy but correct language' },
  other: { serious: false, say: 'anything else' },
}

export function systemPrompt(meta: VideoMeta): string {
  return [
    'You work in the newsroom of a national Hindi TV news channel that is known for sending weak work back. A finished video is checked by several desks; you are one of them. The owner wants many good videos a day: a video with a serious fault is stopped, one with small blemishes goes out. Judge only your own task. Name only faults you can see in the frames or read in the words given to you: never invent one, never excuse one.',
    `FORMAT of this video: ${FORMAT[meta.kind]}`,
    'You get the title and text it goes out with, the script when there is one, what was said (speech-to-text in pieces of a few seconds: small spelling errors there are the transcriber\'s, and a word at the seam of two pieces may be missing), and for some desks contact sheets of frames in time order.',
    'Compare names, posts and numbers only with the text given here, never with your own memory of who holds a post: it is out of date.',
    `Every problem has a "kind":\n${Object.entries(KINDS).map(([k, v]) => `- ${k}: ${v.say}`).join('\n')}`,
    `"severity" is "block" only for a clear case of ${Object.entries(KINDS).filter(([, v]) => v.serious).map(([k]) => k).join(', ')}, which a viewer would notice or be misled by; everything else is "minor", however much it bothers you. When you are not sure that it is a fault, it is "minor".`,
    'Score 1 to 10, use the whole scale: 9-10 = a national channel would run it as it is, 7-8 = professional with small blemishes, 6 = usable but plainly weak, 4-5 = amateurish, 1-3 = unusable. Write in short plain English. Answer JSON only.',
  ].join('\n')
}

const PROBLEMS = '"problems": [{"kind": "one of the kinds", "severity": "block|minor", "where": "0:12 or story 2", "what": "one short sentence"}], "score": 0'

export function deskPrompt(desk: Desk, meta: VideoMeta, verdicts: DeskVerdict[] = []): string {
  if (desk === 'story') {
    return [
      'You are the STORY DESK.',
      '1. "stories": for each story of the script (or the one story): what it is about, who speaks, where it happened, and whether it belongs to the subject and title. A video named for Uttar Pradesh (UP) may hold only events in UP and statements about UP politics or people; another state\'s news does not belong.',
      '2. "speakers": how many different people or events carry the video. "variety" is false when a video that promises several stories, or "who said what", mostly gives one person at one event.',
      '(\'title_ok\' and \'clear\' are always true or false; with no speech, judge from the title, the text and the frames.)',
      '3. "quotes": every line in quotation marks in the title and headlines: is it really said in the video (same words or nearly; the transcriber may spell differently)? "spoken": "yes", "no", or "unclear" when the transcript there is too broken to tell.',
      '4. "title_ok": is everything the title and the opening promise really in the video, said or written on the screen, nothing exaggerated or wrong? A title is a short form: it need not repeat every detail.',
      '5. "clear": would a viewer who knows nothing understand what happened, who, where and why it matters? The title and the text under the video count: what they explain is explained. A story that is only a slogan or a list of names, with no statement or event in it, is not a story: a block problem of kind empty.',
      '"better_title": when the title is a fault, or "clear" is false and a title could say what is missing (who speaks, about whom or what, in answer to whom): a Hindi title of at most 80 characters that says exactly what the video shows, only facts from the text given here, no exaggeration, no quote that is not spoken; else "".',
      `JSON: {"stories": [{"n": 1, "about": "few English words", "speaker": "", "place": "", "belongs": true}], "speakers": 1, "variety": true, "quotes": [{"text": "", "spoken": "yes|no|unclear"}], "title_ok": true, "clear": true, "better_title": "", ${PROBLEMS}}`,
    ].join('\n')
  }
  if (desk === 'edit') {
    return [
      `You are the VIDEO EDITOR, reading the timed transcript${meta.kind === 'clip' ? ' of one clip' : ''}.`,
      meta.kind === 'clip'
        ? '1. Does the clip give one complete statement or moment, and stop at a natural point? An agency clip may begin with a reporter\'s question or in the middle of a talk: that is minor when the point is still clear.'
        : '1. Does every speaker\'s clip begin and end on a complete thought? A clip that the narrator, the next story or the end cuts off in the middle of a sentence, a list or a name is a block problem of kind cut. Judge only where a story really changes or the video ends, not at the seams of the transcript pieces.',
      '2. Dead air, a stretch where the narrator should speak and nobody does, a line said twice, talk after the sign-off, a narrator speaking over somebody.',
      '3. Order and pace: does the opening say at once what this is about; does any part drag or repeat itself?',
      `JSON: {"complete": true, ${PROBLEMS}}`,
    ].join('\n')
  }
  if (desk === 'language') {
    return [
      'You are the LANGUAGE DESK, the last pair of eyes on every written word.',
      `1. "screen": read every different ${CAPTIONED.has(meta.kind) ? 'headline, caption strip and name strap' : 'text'} in the frames, letter by letter, and copy the ones that are wrong: garbled or meaningless Hindi, a word that does not exist, a wrong name, text cut off or covered by other text. ${CAPTIONED.has(meta.kind) ? 'Caption strips are burned in by us from automatic speech-to-text, so a wrong word there is OUR fault, seen by every viewer: "राजनाद" for राजनाथ, "गंभी" for गांधी, or "साथ करा है" where a real sentence should be. A caption strip is a piece of a longer sentence: being short is normal, wrong words are not. A speaker\'s own dialect or grammar is not a fault.' : 'Text that is still appearing (animated in) is normal.'} Do not list a text you cannot read because the frame is small. An empty list means every text is right.`,
      '2. The script and the title: correct, natural Hindi (or English), names and places spelled right and the same everywhere.',
      '"right": the whole strip as it should read, only when the script, the source text or what was said makes you sure; else "". "name": true when the wrong word is the name of a person, a party or a place, or a number.',
      `List every wrong text in "screen"; do not repeat it in "problems". JSON: {"screen": [{"at": "0:12", "text": "as on screen", "wrong": "what is wrong", "right": "", "name": false}], ${PROBLEMS}}`,
    ].join('\n')
  }
  if (desk === 'look') {
    return [
      'You are the ART DIRECTOR.',
      '1. Layout: is the text readable, well placed, not crowded; is the frame well used? A picture that is a small box with blur on all four sides, or large empty panels, looks amateur: 5 when it is most of the video. The empty lower part of a text Reel is the template: at most a minor remark, never under 7 for that alone. A wide TV picture across the full width of a vertical video, with blur or graphics above and below, is common and acceptable: at best 7 or 8, minor.',
      '2. Pictures: sharp, not stretched, about the story, changing often enough. A reporter\'s microphone with a channel\'s name on it is part of the scene, not a watermark.',
      '3. Block problems (kinds picture, name, unsafe): another outlet\'s logo or watermark laid over the picture, a logo used as decoration, the flag or colours of India on a story that has nothing to do with India, cheerful stock footage on a sad story, a picture of something or someone else, blood or a badly hurt or dead person, an AI presenter whose mouth does not fit, broken graphics.',
      `JSON: {${PROBLEMS}}`,
    ].join('\n')
  }
  return [
    'You are the FINAL EDITOR. The desks have looked at their parts; now watch the whole as a viewer who meets it on the phone, and decide whether it goes out under the channel\'s name. You alone give the pass, and you may stop a video that every desk passed.',
    `The desks said:\n${verdicts.map((v) => `- ${v.desk}: ${v.score} of 10${v.minor.length ? `; ${v.minor.slice(0, 4).join('; ')}` : ''}`).join('\n') || '- nothing'}`,
    'Ask yourself: would I stop scrolling; do I understand it at once; do words, voice and pictures tell the same story; would I be proud of it, or is it filler? The desks have checked the facts. "pass" is false only for a serious fault they missed (then "fault" is its kind), or when the whole video is so poor that the channel would be ashamed of it. A plain headline, few pictures, text cards, a photo shown twice or missing background are no reason to stop it: write them into "why".',
    '"scores": "look", "story", "words" (narration and text), "worth" (is it worth a viewer\'s time). "why": your verdict in one sentence.',
    'JSON: {"pass": true, "fault": "", "why": "", "scores": {"look": 0, "story": 0, "words": 0, "worth": 0}}',
  ].join('\n')
}

export function contextText(meta: VideoMeta, m: Measured, heard: Heard[], frameTimes: number[][]): string {
  const said = heard.map((s) => `[${at(s.start)}] ${s.text}`).join('\n').slice(0, 14_000)
  return [
    `Title: ${meta.title}`,
    meta.subject ? `Subject: ${meta.subject}` : '',
    `Length: ${at(m.duration)}, ${m.width}x${m.height}, about ${m.cuts} hard cuts.`,
    meta.caption ? `Caption: ${meta.caption.slice(0, 900)}` : meta.description ? `Description: ${meta.description.slice(0, 900)}` : '',
    meta.script.length ? `Script:\n${meta.script.map((s, i) => `Story ${i + 1}: ${s.headline}${s.narration ? `\n  Narrator: ${s.narration}` : ''}`).join('\n')}` : 'Script: none sent.',
    meta.source ? `Source text:\n${meta.source}` : '',
    `What is said:\n${said || '(no speech was heard)'}`,
    frameTimes.length ? `Contact sheets: ${frameTimes.map((t, i) => `sheet ${i + 1} at ${t.map(at).join(', ')}`).join('; ')} (left to right, then the next row).` : '',
  ].filter(Boolean).join('\n\n')
}

export interface DeskVerdict {
  desk: Desk
  pass: boolean
  score: number
  /** Why it stops the video; [] when it passes. */
  reasons: Reason[]
  minor: string[]
  fixes: Fixes
}

/** The bar (2 Jan 2027; 6, and 7 on average, before): no serious fault, no desk's mark under 5, the final editor's marks at least 5 each and 6 on average. */
export const MIN_SCORE = 5
export const MIN_AVERAGE = 6
export const WRONG_TEXTS = 2

const DEV = /[\u0900-\u097F]/
const ROUNDUP = /बड़ी ख़?बरें|क्या हुआ|बुलेटिन|किसने क्या/

function json(raw: unknown): Record<string, unknown> | null {
  try {
    const v = JSON.parse(String(raw ?? '').trim().replace(/^```(?:json)?\s*|\s*```$/g, '')) as unknown
    return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null
  } catch {
    return null
  }
}
const mark = (v: unknown) => { const n = Number(v); return Number.isFinite(n) && n >= 1 && n <= 10 ? Math.round(n) : null }
const list = (v: unknown) => (Array.isArray(v) ? v : []).slice(0, 20).map((x) => (x ?? {}) as Record<string, unknown>)

/** One desk's answer, or null when something the decision needs is missing (then the video does not pass). */
export function readDesk(desk: Desk, meta: VideoMeta, raw: unknown): DeskVerdict | null {
  const v = json(raw)
  if (!v) return null
  const reasons: Reason[] = []
  const fixes: Fixes = {}
  const stop = (code: string, what: string, more: Partial<Reason> = {}) => reasons.push({ desk, code, what, ...more })
  const stopped = () => reasons.some((r) => !r.small)
  if (desk === 'final') {
    const s = (v.scores ?? {}) as Record<string, unknown>
    const marks = (['look', 'story', 'words', 'worth'] as const).map((k) => [k, mark(s[k])] as const)
    if (typeof v.pass !== 'boolean' || marks.some(([, n]) => n === null)) return null
    const avg = marks.reduce((a, [, n]) => a + (n ?? 0), 0) / marks.length
    const low = marks.filter(([, n]) => (n ?? 0) < MIN_SCORE)
    // A "no" without a serious fault and with good enough marks is an opinion: written down, not followed.
    const fault = KINDS[str(v.fault, 20)]?.serious === true
    if ((!v.pass && fault) || low.length || avg < MIN_AVERAGE) stop('final', `${str(v.why, 240) || 'not good enough to publish'} (${marks.map(([k, n]) => `${k} ${n}`).join(', ')})`)
    return { desk, pass: !reasons.length, score: Math.round(avg), reasons, minor: reasons.length ? [] : [str(v.why, 240)].filter(Boolean), fixes }
  }
  const score = mark(v.score)
  if (score === null || !Array.isArray(v.problems)) return null
  const minor: string[] = []
  for (const p of list(v.problems)) {
    const what = str(p.what, 240)
    if (!what) continue
    const line = str(p.where, 40) ? `${what} (${str(p.where, 40)})` : what
    const kind = str(p.kind, 20)
    // Wrong words on the screen come as a list of their own ("screen"); said again here they would hide the repair.
    if (p.severity === 'block' && kind === 'caption' && list(v.screen).length) continue
    // A kind nobody knows is taken seriously.
    if (p.severity === 'block' && KINDS[kind]?.serious !== false) {
      stop(kind in KINDS ? kind : desk, line, KINDS[kind]?.fix ? { fix: KINDS[kind].fix } : {})
      if (KINDS[kind]?.fix === 'captions') fixes.dropCaptions = true
    } else if (p.severity === 'block' && KINDS[kind].fix) stop(kind, line, { small: true, fix: KINDS[kind].fix })
    else minor.push(line)
  }
  if (desk === 'story') {
    if (typeof v.title_ok !== 'boolean') return null
    const out = list(v.stories).map((o, i) => ({ n: Math.round(num(o.n, i + 1)), about: str(o.about, 120), belongs: o.belongs !== false })).filter((s) => !s.belongs)
    if (out.length) {
      fixes.dropStories = out.map((s) => s.n - 1).filter((n) => n >= 0 && n < Math.max(1, meta.script.length))
      stop('subject', `does not belong here: ${out.map((s) => s.about).join('; ')}`)
    }
    const unsaid = list(v.quotes).filter((q) => q.spoken === 'no' && str(q.text, 160))
    // A title is mended with a better one; a quote nobody says may stand only where the title can be changed.
    if (unsaid.length) stop('quote', `in quotation marks but not said in the video: "${str(unsaid[0].text, 120)}"`, { fix: 'title' })
    if (!v.title_ok) stop('title', 'the title promises something the video does not have', { small: true, fix: 'title' })
    if (v.clear === false) stop('unclear', `a new viewer would not understand the story${minor.length ? `: ${minor[0]}` : ''}`, { small: true, fix: 'title' })
    if (v.variety === false && (meta.kind === 'bulletin' || ROUNDUP.test(meta.title))) stop('variety', 'it promises several voices or stories but mostly gives one person at one event')
    const t = str(v.better_title, 100)
    if (reasons.some((r) => r.fix === 'title') && t.length >= 10 && t.length <= 90 && DEV.test(t) && !AGENCY.test(t) && !/https?:|\bAI\b/i.test(t)) fixes.title = t
  }
  if (desk === 'edit' && v.complete === false && !stopped()) stop('cut-off', 'a clip is cut off in the middle of a sentence')
  if (desk === 'language') {
    if (!Array.isArray(v.screen)) return null
    const wrong = list(v.screen).map((o) => ({ at: str(o.at, 12), text: str(o.text, 120), wrong: str(o.wrong, 120), right: str(o.right, 160), name: o.name === true })).filter((x) => x.text && x.wrong)
    // Two wrong texts, or one wrong name or number: the viewer reads them even with the sound off. Ours to mend where they are captions.
    if (wrong.length >= WRONG_TEXTS || wrong.some((x) => x.name)) {
      stop('captions', `wrong words on screen: ${wrong.slice(0, 4).map((x) => `"${x.text}" (${x.at})`).join(', ')}`, CAPTIONED.has(meta.kind) ? { fix: 'captions' } : {})
      fixes.captions = wrong.slice(0, 12).map(({ at: when, text, right }) => ({ at: when, text, right: DEV.test(right) && !AGENCY.test(right) ? right : '' }))
      fixes.dropCaptions = true
    } else if (wrong.length) minor.push(`wrong word on screen: "${wrong[0].text}" (${wrong[0].at})`)
  }
  if (score < MIN_SCORE && !stopped()) stop('low-score', `${score} of 10${minor.length ? `: ${minor.slice(0, 2).join('; ')}` : ''}`)
  return { desk, pass: !stopped(), score, reasons, minor, fixes }
}

export interface Decision {
  pass: boolean
  /** Everything that holds it back can be mended in this very file, by the caller, with `fixes`. */
  repair: boolean
  reasons: Reason[]
  fixes: Fixes
  notes: string[]
  desks: Record<string, { pass: boolean; score: number }>
}

/** Is there something in `fixes` to mend this fault with, and can the caller do it? */
const mendable = (r: Reason, fixes: Fixes, meta: VideoMeta) => !!r.fix && meta.repairs.includes(r.fix) && (r.fix === 'title' ? !!fixes.title : r.fix === 'captions' ? !!(fixes.captions?.length || fixes.dropCaptions) : !!fixes.maxSeconds)

/** What holds a video back now: every serious fault, and a small one that the caller can mend at once. */
export function holdsBack(meta: VideoMeta, reasons: Reason[], fixes: Fixes): Reason[] {
  return reasons.filter((r) => !r.small || mendable(r, fixes, meta))
}

/** The desks that need not look again after this repair: they passed, and what they judged does not change. */
export function keptDesks(verdicts: (DeskVerdict | null)[], fixes: Fixes): DeskVerdict[] {
  const again = new Set<Desk>(['final'])
  if (fixes.title) for (const d of ['story', 'language'] as const) again.add(d)
  if (fixes.captions || fixes.dropCaptions) again.add('language')
  if (fixes.dropCaptions && !fixes.captions) again.add('look')
  if (fixes.maxSeconds || fixes.loudness || fixes.dropStories) for (const d of DESKS) again.add(d)
  return verdicts.filter((v): v is DeskVerdict => !!v && v.pass && !v.reasons.length && !again.has(v.desk))
}

/** Everything together: no serious fault, every desk that had to answer did and passed, and the final editor said yes. */
export function decide(meta: VideoMeta, measured: { reasons: Reason[]; fixes: Fixes }, said: { reasons: Reason[] }, verdicts: (DeskVerdict | null)[], failure = ''): Decision {
  const got = verdicts.filter((v): v is DeskVerdict => !!v)
  const every: Reason[] = [...measured.reasons, ...said.reasons].map((r) => ({ desk: 'machine', ...r }))
  for (const v of got) every.push(...v.reasons)
  const fixes: Fixes = Object.assign({}, measured.fixes, ...got.map((v) => v.fixes))
  const reasons = holdsBack(meta, every, fixes)
  const letGo = every.filter((r) => !reasons.includes(r)).map((r) => `${r.desk} (small): ${r.what}`)
  const repair = reasons.length > 0 && reasons.every((r) => mendable(r, fixes, meta))
  const missing = [...desksFor(meta.kind), 'final' as const].filter((d) => !got.some((v) => v.desk === d))
  // The final editor is not asked about a video that is already stopped.
  const silent = reasons.length ? missing.filter((d) => d !== 'final') : missing
  if (silent.length) reasons.push({ desk: silent[0], code: 'check-failed', what: failure || `no readable answer from: ${silent.join(', ')}` })
  return { pass: reasons.length === 0, repair: repair && !silent.length, reasons, fixes, notes: [...letGo, ...got.flatMap((v) => v.minor.map((x) => `${v.desk}: ${x}`))], desks: Object.fromEntries(got.map((v) => [v.desk, { pass: v.pass, score: v.score }])) }
}
