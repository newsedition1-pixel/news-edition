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
}

const DEV = /[\u0900-\u097F]/
const BAD = /(IANS|आईएएनएस|\bAI\b|https?:)/i

export function takePrompt(title: string, text: string, pieces: TakePiece[], maxSeconds: number): { system: string; user: string } {
  return {
    system: [
      'You edit a Hindi TV news package. You get the transcript of one clip, in numbered pieces with their times (speech-to-text: small errors are normal), and the agency\'s headline.',
      `Pick the run of pieces next to each other, at most ${Math.floor(maxSeconds)} seconds long, that gives the ONE strongest complete statement: it starts where a thought starts and ends where it ends, never in the middle of a sentence, a list or a name, and a viewer who hears only this understands the point.`,
      'If no such run exists (only slogans, a list of names, half sentences, noise, or the talk is not about the headline), answer {"ok": false, "why": "few English words"}.',
      'Write "headline": Hindi, at most 60 characters. When a person speaks: the speaker, a colon and the key words in “ ”, taken from what is said in the chosen run, correctly spelled. Never put words in quotation marks that are not said there. When it is not a statement: what happens, in plain words. No agency name.',
      'Answer JSON only: {"ok": true, "from": 2, "to": 4, "headline": "..."}.',
    ].join('\n'),
    user: `Agency headline: ${title}\nAgency text: ${text.replace(/\s+/g, ' ').slice(0, 700)}\n\nPieces:\n${pieces.map((p, i) => `${i + 1} [${p.start.toFixed(1)}-${p.end.toFixed(1)} s] ${p.text}`).join('\n')}`,
  }
}

const words = (t: string) => t.normalize('NFC').replace(/[^\p{L}\p{M}\p{N}\s]/gu, ' ').split(/\s+/).filter(Boolean)

/** The model's choice, checked: a run of known pieces, 3 seconds or more and not over the limit, with a headline whose quote is said in it. */
export function checkTake(raw: unknown, pieces: TakePiece[], maxSeconds: number): { take: Take } | { why: string } {
  const v = (raw ?? {}) as { ok?: unknown; from?: unknown; to?: unknown; headline?: unknown; why?: unknown }
  if (v.ok === false) return { why: `no complete statement${typeof v.why === 'string' && v.why ? ` (${v.why.slice(0, 80)})` : ''}` }
  const from = Number(v.from) - 1
  const to = Number(v.to) - 1
  if (!Number.isInteger(from) || !Number.isInteger(to) || from < 0 || to < from || to >= pieces.length) return { why: 'no usable answer' }
  const start = pieces[from].start
  const end = pieces[to].end
  if (end - start < 3 || end - start > maxSeconds + 3) return { why: `chosen part is ${(end - start).toFixed(0)} s long` }
  const headline = typeof v.headline === 'string' ? v.headline.replace(/\s+/g, ' ').trim() : ''
  if (headline.length < 8 || headline.length > 80 || !DEV.test(headline) || BAD.test(headline)) return { why: 'headline failed the checks' }
  const quote = headline.match(/[“"]([^”"]+)[”"]/)?.[1]
  if (quote) {
    const said = new Set(pieces.slice(from, to + 1).flatMap((p) => words(p.text)))
    const q = words(quote)
    if (q.filter((w) => said.has(w)).length / Math.max(1, q.length) < 0.6) return { why: `the headline quotes words that are not said: ${quote.slice(0, 60)}` }
  }
  return { take: { start, end, headline } }
}
