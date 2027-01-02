/**
 * Cutting one IANS clip to the statement that goes into a package (ians/package.mjs). On 1 Jan 2027 all three versions of a package
 * were stopped by the quality check because clips began or ended in the middle of a question, and because a clip with too few
 * words for captions was used whole. Pure and unit-tested.
 */
const count = (said) => (said ?? []).reduce((n, s) => n + String(s.text).split(/\s+/).filter(Boolean).length, 0)

/**
 * What to do with a clip, by the words heard in it (captions.mjs, *.all): 'unheard' (could not be listened to: nobody knows where
 * to cut it, so it is left out), 'speech' (only a complete statement of it may be used) or 'scenes' (a fire, a market, a few
 * shouts: any stretch will do).
 */
export function kindOfClip(said, seconds) {
  if (!Array.isArray(said)) return 'unheard'
  const n = count(said)
  return n >= 6 && (n >= 12 || n / Math.max(1, seconds) >= 0.4) ? 'speech' : 'scenes'
}

/** How far a cut may move to find the gap in the voice. */
const REACH = 0.9

/**
 * The exact cut of a take: { start, end } in the clip. An end that falls inside a piece of the transcript ("loose") is only
 * estimated from its words, so it moves to the quietest moment near it; the others already lie in a gap. Never outside the clip.
 */
export function takeEdges(take, quietest, duration) {
  const start = take.loose?.start ? quietest(Math.max(0, take.start - REACH), take.start + REACH) ?? take.start : take.start
  const end = take.loose?.end ? quietest(Math.max(start + 2, take.end - REACH), Math.min(duration, take.end + REACH)) ?? take.end : take.end
  return { start: Math.max(0, start), end: Math.min(duration, end) }
}

/** The take's words with times from its own start, for the captions. */
export function takeCaptions(take, said, { start, end }) {
  const list = take.segments?.length ? take.segments : said.filter((s) => s.start >= take.start - 0.05 && s.end <= take.end + 0.05)
  const at = (t) => Math.round(Math.min(Math.max(0, t - start), end - start) * 100) / 100
  return list
    .map((s, i) => ({ ...s, start: i === 0 ? 0 : at(s.start), end: i === list.length - 1 ? at(end) : at(s.end) }))
    .filter((s) => s.end - s.start > 0.2 && String(s.text).trim())
}

/** The package's opening line from a whole title: no series name, no hashtag; '' when nothing is left or it is too long for the screen. */
export function hookOf(title) {
  const hook = String(title ?? '').replace(/#\S+/g, '').replace(/^\s*(आज UP में क्या हुआ|बड़ी ख़?बरें|आज की बड़ी ख़?बरें)\s*[:：|]\s*/, '').replace(/\s+/g, ' ').trim()
  return hook.length >= 8 && hook.length <= 70 ? hook : ''
}

/** A single clip's statement: at most this long, and at least this long (the check takes no clip under 6 seconds). */
export const REEL_TAKE_MAX = 45
export const REEL_TAKE_MIN = 8

/**
 * What a single clip becomes (ians/auto.mjs): { skip } when it cannot make a good Reel, { stretch, headline } when it is cut to its
 * statement (`context`: its background in one sentence, for the post), {} when it goes out whole as before (scenes, or a clip that could not be listened to). `captioned`: enough is said for
 * captions; `take`: the site's answer for a clip with speech, `edges` its exact cut.
 */
export function reelPart({ title, kind, captioned, take = null, edges = null }) {
  const quoted = /[“”"]/.test(title)
  if (kind === 'unheard') return {}
  if (kind === 'scenes') return quoted ? { skip: 'a quote in the headline, but nobody speaks' } : {}
  // A star at an airport says a few words: no statement, and none is needed.
  if (!take) return quoted || captioned ? { skip: 'speech, but no complete statement' } : {}
  if (edges.end - edges.start < REEL_TAKE_MIN) return { skip: `its statement is only ${(edges.end - edges.start).toFixed(0)} s long` }
  return { stretch: `${edges.start.toFixed(2)}-${edges.end.toFixed(2)}`, headline: take.headline, ...(take.context ? { context: take.context } : {}) }
}

/** The clips that were listened to and left out, for a day: { name: time }. */
export const unfitNow = (unfit, now = Date.now()) => Object.fromEntries(Object.entries(unfit ?? {}).filter(([, t]) => now - t < 24 * 3_600_000))
