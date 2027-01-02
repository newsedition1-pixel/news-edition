/**
 * Clips that carry their fault in their own picture (2 Jan 2027, 9:30 PM: the agency's clip of Neha Bora had another story's headline
 * burned into it, "ईरान पर हमले को लेकर सपा सांसद …"; the quality check rightly stopped the package, and the same clip went into all three
 * versions). Another cut or title does not mend that, so the clip stays out of the slot's next version.
 *
 * The check names the moment ("… (0:28–0:43)"); `shown` says which clip is on screen when: [{ clip, start, end }] in seconds.
 */
const PICTURE = new Set(['picture', 'text'])
const AT = /(\d{1,2}):(\d{2})(?:\s*[–—-]\s*(\d{1,2}):(\d{2}))?/
const plain = (t) => String(t ?? '').normalize('NFC').replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ').trim()

/** [from, to] in seconds of the last moment named in a fault, or null. */
export function momentOf(what) {
  const m = String(what ?? '').match(new RegExp(`\\(${AT.source}\\)\\s*$`)) ?? String(what ?? '').match(new RegExp(`^\\s*${AT.source}`))
  if (!m) return null
  const from = Number(m[1]) * 60 + Number(m[2])
  return [from, m[3] === undefined ? from : Math.max(from, Number(m[3]) * 60 + Number(m[4]))]
}

/** The clip that is on screen for most of this moment, or -1. A moment that spreads over several clips blames none of them. */
function clipAt([from, to], shown) {
  const per = new Map()
  for (const s of shown) {
    const both = Math.min(to + 0.5, s.end) - Math.max(from - 0.5, s.start)
    if (both > 0) per.set(s.clip, (per.get(s.clip) ?? 0) + both)
  }
  const best = [...per].sort((a, b) => b[1] - a[1])[0]
  return best && best[1] >= 0.7 * (to - from + 1) ? best[0] : -1
}

/**
 * Indexes of the clips to leave out. quality = out/quality.json; ours = every text we put on the screen ourselves (headlines, captions,
 * the narrator's lines): wrong words in those are ours to mend and blame no clip.
 */
export function spoiledClips(quality, shown, ours = []) {
  if (!shown?.length) return []
  const own = plain(ours.join(' '))
  const moments = (quality?.reasons ?? []).filter((r) => PICTURE.has(r.code) && !r.small).map((r) => momentOf(r.what))
  for (const w of quality?.fixes?.captions ?? []) {
    const words = plain(w.text).split(' ').filter((x) => x.length > 1)
    const known = words.filter((x) => ` ${own} `.includes(` ${x} `)).length
    if (words.length >= 4 && known < words.length * 0.6) moments.push(momentOf(w.at))
  }
  return [...new Set(moments.filter(Boolean).map((m) => clipAt(m, shown)).filter((i) => i >= 0))]
}
