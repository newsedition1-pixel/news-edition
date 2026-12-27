/**
 * The news bulletin without a presenter (Amit's choice on 21 Dec 2026: the AI anchor did not look professional).
 * Every part becomes voice over full-screen pictures and graphics; the opening and closing parts get a headline
 * card. The voice is still AI-made, so a small "AI voice" badge stays on screen and the upload words say so.
 */

const DISCLOSE = {
  hi: ['इस वीडियो में एंकर AI से बनाई गई है (AI-generated presenter)।', 'इस वीडियो में आवाज़ AI से बनाई गई है (AI-generated voice)।'],
  en: ['The presenter in this video is AI-generated.', 'The voice in this video is AI-generated.'],
}

/** Turns the anchor parts of `spec` into voice-over parts with headline cards. */
export function toVoiceBulletin(spec, { title = '', lang = spec.lang } = {}) {
  const hi = lang !== 'en'
  const segs = spec.segments
  segs.forEach((s, i) => {
    if (s.role !== 'anchor') return
    s.role = 'vo'
    delete s.anchorVideo
    // Stock-footage search terms: borrow the next (or previous) part's when the writer gave the anchor part none.
    if (!s.broll?.length) s.broll = (segs[i + 1]?.broll ?? segs[i - 1]?.broll ?? []).slice(0, 3)
    if (s.visual) return
    const last = i === segs.length - 1
    s.visual = last
      ? { kind: 'headline', kicker: 'NewsEdition', title: hi ? 'पूरी ख़बर पढ़ें: newsedition.in' : 'Read the full story: newsedition.in' }
      : { kind: 'headline', kicker: hi ? 'बड़ी ख़बर' : 'Top story', title: s.strap || title || spec.topic }
  })
  spec.voiceOnly = true
  spec.aiBadge = hi ? 'AI आवाज़' : 'AI voice'
  return spec
}

/** Rewrites the AI disclosure in the upload words from "AI presenter" to "AI voice". */
export function voiceDisclosure(words, lang) {
  const [from, to] = DISCLOSE[lang === 'en' ? 'en' : 'hi']
  const fix = (t) => (typeof t === 'string' ? t.split(from).join(to) : t)
  if (words.youtube) words.youtube.description = fix(words.youtube.description)
  words.caption = fix(words.caption)
  for (const sh of words.shorts ?? []) {
    if (sh.youtube) sh.youtube.description = fix(sh.youtube.description)
    sh.caption = fix(sh.caption)
  }
  return words
}
