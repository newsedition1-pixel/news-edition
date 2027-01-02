/**
 * Public reaction for IANS news packages (owner 31 Dec 2026: "agr public reaction mile to vo bhi add kr diya krna"): a clip
 * of ordinary people's views (IANS vox pop) on the same story as the package's clips, added before the last clip.
 */
/**
 * Ordinary people who say something, looked for in the headline only (2 Jan 2027: an avalanche rescue, "41 लोगों को सुरक्षित निकाला", was
 * taken for the public's view of the attacks on Iran because its text spoke of "स्थानीय लोग"; the quality check refused the package
 * twice). People something is done to, or said to ("लोगों को", "लोगों से"), and the dead are no reaction.
 */
const PEOPLE = '(?:जनता|आम लोग|लोग|लोगों|स्थानीय निवासी|निवासियों|राहगीरों?|यात्रियों|यात्री|श्रद्धालुओं|श्रद्धालु|छात्रों|छात्राओं|किसानों|व्यापारियों|दुकानदारों|महिलाओं|युवाओं|मतदाताओं|वोटरों?)(?![\\p{L}\\p{M}])'
const SAY = '(?:प्रतिक्रिया|राय(?![\\p{L}\\p{M}])|कहा|कहना|बताया|बताई|बोले|बोली|जताई|जताया|उठाए|रखी)'
const PUBLIC = new RegExp(`(?<![\\p{L}\\p{M}])${PEOPLE}(?!\\s+(?:को|से|के लिए)(?![\\p{L}\\p{M}]))[^,:।!|]{0,15}${SAY}|vox ?pop|public reaction|people react|locals (?:say|react)`, 'iu')
const DEAD = /मौत|शव|मृत|मारे गए/
const STOP = new Set(['में', 'की', 'के', 'का', 'को', 'ने', 'से', 'पर', 'और', 'है', 'हैं', 'था', 'थे', 'यह', 'वह', 'कहा', 'बोले', 'बोलीं', 'लोगों', 'लोग', 'जनता', 'प्रतिक्रिया', 'राय', 'बयान', 'बड़ा', 'बड़ी', 'नेता', 'साथ', 'लिए', 'बाद', 'बात', 'दिया', 'किया', 'करते', 'करने', 'करें', 'हुए', 'हुआ', 'रहे', 'रही', 'एक', 'भी', 'तो', 'अब', 'आज'])

export function isPublicReaction(title = '') {
  return PUBLIC.test(title) && !DEAD.test(title)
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

/** The best public-reaction clip for the package, or null. left = names of clips the quality check has already thrown out of this slot. */
export function pickReaction(candidates, chosen, left = new Set()) {
  const used = new Set([...chosen.map((c) => c.name), ...left])
  return candidates.find((c) => !used.has(c.name) && isPublicReaction(c.title) && relatedTo(c, chosen)) ?? null
}
