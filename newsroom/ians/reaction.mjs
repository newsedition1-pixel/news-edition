/**
 * Public reaction for IANS news packages (owner 31 Dec 2026: "agr public reaction mile to vo bhi add kr diya krna"): a clip
 * of ordinary people's views (IANS vox pop) on the same story as the package's clips, added before the last clip.
 */
const PUBLIC = /(लोगों ने|लोगों की|लोगों का|लोगों से|जनता|आम लोग|आम जनता|स्थानीय लोग|स्थानीय निवासी|राहगीर|यात्रियों|यात्री|श्रद्धालु|छात्रों|छात्राओं|किसानों|व्यापारियों|महिलाओं ने|युवाओं|मतदाता|वोटर|प्रतिक्रिया|राय|बोले लोग|vox ?pop|public reaction|people react|locals)/i
const STOP = new Set(['में', 'की', 'के', 'का', 'को', 'ने', 'से', 'पर', 'और', 'है', 'हैं', 'था', 'थे', 'यह', 'वह', 'कहा', 'बोले', 'बोलीं', 'लोगों', 'लोग', 'जनता', 'प्रतिक्रिया', 'राय', 'बयान', 'बड़ा', 'बड़ी', 'नेता', 'साथ', 'लिए', 'बाद', 'बात', 'दिया', 'किया', 'करते', 'करने', 'करें', 'हुए', 'हुआ', 'रहे', 'रही', 'एक', 'भी', 'तो', 'अब', 'आज'])

export function isPublicReaction(title = '', text = '') {
  return PUBLIC.test(`${title}\n${text}`)
}

function words(s = '') {
  return new Set(String(s).replace(/[^\p{L}\p{M}\p{N}\s]/gu, ' ').split(/\s+/).filter((w) => w.length >= 3 && !STOP.has(w)))
}

/** True when the clip shares at least two meaningful words (names, places, topic) with the package's clips. */
export function relatedTo(clip, chosen) {
  const mine = words(`${clip.title} ${clip.text ?? ''}`)
  const theirs = words(chosen.map((c) => `${c.title} ${c.text ?? ''}`).join(' '))
  let n = 0
  for (const w of mine) if (theirs.has(w)) n++
  return n >= 2
}

/** The best public-reaction clip for the package, or null. */
export function pickReaction(candidates, chosen) {
  const used = new Set(chosen.map((c) => c.name))
  return candidates.find((c) => !used.has(c.name) && isPublicReaction(c.title, c.text) && relatedTo(c, chosen)) ?? null
}
