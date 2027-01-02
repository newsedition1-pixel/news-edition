/**
 * Which stretch of an IANS clip goes into a news package (owner 1 Jan 2027, on a package whose clips stopped in the middle of a
 * sentence and whose headline quoted words nobody said: "Aisa aage se bilkul bhi nahi chahiye"). The clip's words, in pieces cut at
 * the speaker's pauses, go to the model, which picks the run of pieces that is one complete statement and writes a headline from
 * the words really said. A clip with no such statement is left out of the package. Pure (prompt and checks), unit-tested.
 */
export interface TakePiece {
  start: number
  end: number
  text: string
}

export interface Take {
  start: number
  end: number
  headline: string
  /** The statement starts or ends inside a piece: the time is worked out from the words before it, and the caller moves it to the nearest gap in the voice. */
  loose: { start: boolean; end: boolean }
  /** One sentence of background for the post under a single Reel (`alone`), from the agency text; '' when there is none. */
  context?: string
  /** The words of the statement, for its captions. */
  segments: TakePiece[]
}

const DEV = /[\u0900-\u097F]/
const BAD = /(IANS|आईएएनएस|\bAI\b|https?:)/i

/**
 * `alone`: the clip goes out as a Reel of its own (ians/auto.mjs), with no narrator to say what it is about. On 2 Jan 2027 the story
 * desk stopped one titled "X: “will have to be born again”", because nothing said whom he spoke of or whom he answered.
 */
export function takePrompt(title: string, text: string, pieces: TakePiece[], maxSeconds: number, alone = false, file = ''): { system: string; user: string } {
  return {
    system: [
      'You edit a Hindi TV news package. You get the transcript of one clip, in numbered pieces with their times (speech-to-text: small errors are normal), and the agency\'s headline.',
      `Pick the run of pieces next to each other, at most ${Math.floor(maxSeconds)} seconds long, that gives the ONE strongest complete statement: it starts where a thought starts and ends where it ends, never in the middle of a sentence, a list or a name, and a viewer who hears only this understands the point. Use most of the seconds when the speaker keeps to the point; a whole thought matters more than length.`,
      'The pieces are cut by time, so a sentence often runs over two of them and a piece often ends with the first words of the next sentence. Give the exact start and end: "first" = the first 3 words of the statement and "last" = its last 3 words, copied letter by letter from pieces "from" and "to". Leave out a new sentence, a question or a name that only begins at the end.',
      'The viewer hears nothing before it: a statement that leans on something said earlier ("this should be tested", "he said so") counts only when the run itself says what is meant.',
      'If no such run exists (only slogans, a list of names, half sentences, noise, or the talk is not about the headline), answer {"ok": false, "why": "few English words"}.',
      `Write "headline": Hindi, at most ${alone ? 75 : 60} characters. When a person speaks: the speaker, a colon and the key words in “ ”, taken from what is said in the chosen run, correctly spelled. Never put words in quotation marks that are not said there. When it is not a statement: what happens, in plain words. No agency name.`,
      ...(alone ? [ALONE] : []),
      ...(file ? ['The agency\'s file name reads "who on what". When neither its headline nor its text says who speaks, take the speaker\'s full name from it, in Hindi letters, for the headline; never a post or party that no text gives.'] : []),
      `Answer JSON only: {"ok": true, "from": 2, "to": 4, "first": "...", "last": "...", "headline": "..."${alone ? ', "context": "...", "speaker": "..."' : ''}}.`,
    ].join('\n'),
    user: `Agency headline: ${title}\n${file ? `Agency file name: ${file}\n` : ''}Agency text: ${text.replace(/\s+/g, ' ').slice(0, 700)}\n\nPieces:\n${pieces.map((p, i) => `${i + 1} [${p.start.toFixed(1)}-${p.end.toFixed(1)} s] ${p.text}`).join('\n')}`,
  }
}

const ALONE = [
  'This clip goes out alone, with no narrator: somebody who reads only the headline must know whom or what the statement is about. Quote words that name it ("X: “to be like Y you must be born again”", not "X: “must be born again”"); when the run never names it, write it before the speaker: "On Y, X: “...”" (in Hindi: "Y पर X: “...”").',
  'Write "context": one Hindi sentence of 40 to 160 characters for the text under the video: what the statement answers or is about, who else is involved, and where it was made. Only facts from the agency text, told neutrally, with the speaker\'s post or party when the text gives it; no quotation marks, no agency name. "" when the text gives no background.',
  'Write "speaker": the name of the person who speaks, exactly as in the headline; "" when nothing given here names that person. Never a country, a place, an event or a subject. With no name, the headline is only the quote.',
].join(' ')

/** Words of a phrase about something, never of a person's name. */
const NOT_A_NAME = new Set('पर में से को ने लेकर बारे है हैं था थे थी बयान हमला हमले मामला मामले मुद्दा मुद्दे विवाद युद्ध जंग चुनाव सवाल खबर ख़बर'.normalize('NFC').split(' '))

/**
 * The headline of a Reel that goes out alone, with a name before the quote only when it is a real person's: the model must have given
 * it as the speaker, and the agency's text (or its file name) must name somebody. On 2 Jan 2027 "ईरान पर हमले पर: “…”" put a phrase
 * where the name belongs, in the title and under the quote. With no name the quote comes first, then what it is about.
 */
export function namedHeadline(headline: string, speaker: unknown, text: string, file = ''): string {
  const m = headline.match(/^([^“"]*?)\s*[:：]\s*([“"][^”"]+[”"])(.*)$/)
  if (!m) return headline
  const before = m[1].trim()
  const topic = before.match(/^(.+?) पर(?: |$)/)?.[1] ?? ''
  const name = (before.split(' पर ').pop() ?? '').normalize('NFC').trim()
  // The model says who speaks ("" = nobody is named); the headline may write the same name a little shorter or with a post.
  const named = typeof speaker !== 'string' || words(speaker).some((w) => words(name).includes(w))
  const own = words(name)
  const known = words(text)
  const said = own.length > 1 ? own.filter((w) => known.includes(w)).length >= own.length / 2 : known.some((w, i) => w === own[0] && !['पर', 'में', 'से', 'को'].includes(known[i + 1] ?? ''))
  const real = named && own.length > 0 && own.length <= 5 && !own.some((w) => NOT_A_NAME.has(w)) && (said || (!!file && own.length > 1))
  if (real) return headline
  const about = before.match(/^(.+) पर$/)?.[1] ?? topic
  return `${m[2]}${about ? `, ${about} पर बयान` : ''}`
}

const words = (t: string) => t.normalize('NFC').replace(/[^\p{L}\p{M}\p{N}\s]/gu, ' ').split(/\s+/).filter(Boolean)

/** Where a few copied words stand in a text: [start, end) in characters, comparing letters only; null when they are not there. `back` takes the last place. */
export function findWords(text: string, wanted: string, back = false): [number, number] | null {
  const tokens = [...text.normalize('NFC').matchAll(/[\p{L}\p{M}\p{N}]+/gu)].map((m) => ({ w: m[0], a: m.index, b: m.index + m[0].length }))
  const want = words(wanted)
  if (!want.length) return null
  const fits = []
  for (let i = 0; i + want.length <= tokens.length; i++) if (want.every((w, j) => tokens[i + j].w === w)) fits.push(i)
  const i = back ? fits[fits.length - 1] : fits[0]
  return i === undefined ? null : [tokens[i].a, tokens[i + want.length - 1].b]
}

/** The background sentence, or '': Hindi, no agency name, no quote, and most of its words stand in the agency's own text. */
export function checkContext(raw: unknown, text: string): string {
  const s = typeof raw === 'string' ? raw.normalize('NFC').replace(/\s+/g, ' ').trim() : ''
  if (s.length < 30 || s.length > 180 || !DEV.test(s) || BAD.test(s) || /[“”"#@<>]/.test(s)) return ''
  const known = new Set(words(text))
  const own = words(s)
  if (own.filter((w) => known.has(w)).length / own.length < 0.6) return ''
  // A number that the agency did not give is never printed.
  if (own.some((w) => /\p{N}/u.test(w) && !known.has(w))) return ''
  return /[।?!]$/.test(s) ? s : `${s.replace(/[.,;:]+$/, '')}।`
}

/** The model's choice, checked: a run of known pieces, 3 seconds or more and not over the limit, with a headline whose quote is said in it. */
export function checkTake(raw: unknown, pieces: TakePiece[], maxSeconds: number, alone = false): { take: Take } | { why: string } {
  const v = (raw ?? {}) as { ok?: unknown; from?: unknown; to?: unknown; first?: unknown; last?: unknown; headline?: unknown; why?: unknown }
  if (v.ok === false) return { why: `no complete statement${typeof v.why === 'string' && v.why ? ` (${v.why.slice(0, 80)})` : ''}` }
  const from = Number(v.from) - 1
  const to = Number(v.to) - 1
  if (!Number.isInteger(from) || !Number.isInteger(to) || from < 0 || to < from || to >= pieces.length) return { why: 'no usable answer' }
  let start = pieces[from].start
  let end = pieces[to].end
  const loose = { start: false, end: false }
  const segments = pieces.slice(from, to + 1).map((p) => ({ ...p, text: p.text.normalize('NFC') }))
  // The last words first: both may stand in one piece, and cutting the front would move them.
  const tail = typeof v.last === 'string' ? findWords(segments[segments.length - 1].text, v.last, true) : null
  const lastPiece = segments[segments.length - 1]
  const all = lastPiece.text.length
  if (tail && /[\p{L}\p{N}]/u.test(lastPiece.text.slice(tail[1]))) {
    end = lastPiece.start + ((lastPiece.end - lastPiece.start) * tail[1]) / all
    loose.end = true
  }
  const head = typeof v.first === 'string' ? findWords(segments[0].text, v.first) : null
  const firstPiece = segments[0]
  const cutFront = head && /[\p{L}\p{N}]/u.test(firstPiece.text.slice(0, head[0]))
  if (cutFront) {
    start = firstPiece.start + ((firstPiece.end - firstPiece.start) * head[0]) / firstPiece.text.length
    loose.start = true
  }
  if (loose.end) {
    lastPiece.text = lastPiece.text.slice(0, tail![1])
    lastPiece.end = end
  }
  if (cutFront) {
    firstPiece.text = firstPiece.text.slice(head[0])
    firstPiece.start = start
  }
  if (end - start < 3 || end - start > maxSeconds + 3) return { why: `chosen part is ${(end - start).toFixed(0)} s long` }
  const headline = typeof v.headline === 'string' ? v.headline.replace(/\s+/g, ' ').trim() : ''
  if (headline.length < 8 || headline.length > (alone ? 90 : 80) || !DEV.test(headline) || BAD.test(headline)) return { why: 'headline failed the checks' }
  const quote = headline.match(/[“"]([^”"]+)[”"]/)?.[1]
  if (quote) {
    const said = new Set(segments.flatMap((p) => words(p.text)))
    const q = words(quote)
    if (q.filter((w) => said.has(w)).length / Math.max(1, q.length) < 0.6) return { why: `the headline quotes words that are not said: ${quote.slice(0, 60)}` }
  }
  return { take: { start, end, headline, loose, segments } }
}
