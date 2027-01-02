/**
 * Whose picture the narrator's opening shows (2 Jan 2027: the 6:30 PM package said and showed "सैफ अब्बास नकवी" while Manish Tewari was on
 * screen, because the whole opening ran over the first clip). The opening is cut where the next speaker is named, and from there that
 * speaker's own clip is shown; the words on screen change at the same moment. A name that belongs to none of the clips changes nothing.
 */
import { names } from './tv.mjs'

/** Who speaks in a clip, by the headline the package gives it ("मनीष तिवारी: “…”"), or ''. */
export const speakerOf = (headline) => String(headline ?? '').match(/^\s*([^:“”"]{2,50}?)\s*:\s*[“"]/u)?.[1] ?? ''

/** The shortest time one picture stands, in shares of the opening: a name right after the other does not make the picture flicker. */
const SHORTEST = 0.16
/** A new part of a sentence starts at these words, or after a comma or full stop; the picture changes there, not in the middle of a title. */
const JOIN = /^(और|तथा|एवं|जबकि|वहीं|लेकिन|मगर|तो)$/
const ENDS = /[,;।|!?]$/

/**
 * [{ clip, text, from, neutral }]: the opening's stretches in order; clip = index in `speakers`, from = where the stretch starts (0 to 1),
 * neutral = more than one person is named in it, so its picture is blurred until nobody in it can be taken for the other.
 * Always at least one, and the texts together are the whole opening.
 */
export function openingStretches(text, speakers) {
  const words = String(text ?? '').trim().split(/\s+/).filter(Boolean)
  const whole = (clip) => [{ clip, text: words.join(' '), from: 0 }]
  // A part of a name two of the speakers share ("अब्बास") says nothing about who is meant.
  const owner = (w) => {
    const of = speakers.flatMap((s, i) => (s && names(w, s) ? [i] : []))
    return of.length === 1 ? of[0] : -1
  }
  const cuts = []
  for (const [i, w] of words.entries()) {
    const clip = owner(w)
    if (clip < 0 || clip === cuts.at(-1)?.clip) continue
    let at = i
    // Back to the start of this speaker's part, past titles ("शिया धर्मगुरु सैयद"), but never over another speaker's name.
    for (let k = i; k > (cuts.at(-1)?.named ?? -1) + 1 && i - k <= 6; k--) if (JOIN.test(words[k - 1]) || ENDS.test(words[k - 1])) { at = k; break }
    cuts.push({ clip, at, named: i })
  }
  if (!cuts.length) return whole(0)
  cuts[0].at = 0
  const upTo = [0]
  for (const w of words) upTo.push(upTo.at(-1) + w.length + 1)
  const share = (n) => upTo[n] / upTo.at(-1)
  const kept = []
  for (const c of cuts) {
    if (!kept.length || share(c.at) - share(kept.at(-1).at) >= SHORTEST) kept.push({ ...c })
    else kept.at(-1).neutral = true // named too soon after the last one for a picture of their own
  }
  return kept.map((c, n) => ({ clip: c.clip, text: words.slice(c.at, kept[n + 1]?.at ?? words.length).join(' '), from: Math.round(share(c.at) * 1000) / 1000, ...(c.neutral ? { neutral: true } : {}) }))
}
