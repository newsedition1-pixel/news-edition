/**
 * The breaking-news poster's words and layout choices (owner 24 Dec 2026: "Facebook par breaking news Hindi me poster ke saath ...
 * jo breaking twitter se English me jati hai use bhi poster me honi chahiye"). Pure and unit-tested; the drawing is in breakingPoster.ts.
 *
 * The poster carries only what the checked alert line says: no photo (a breaking story has no licensed picture of its own yet), no
 * outlet's name, no AI line. NewsEdition's logo, the "BREAKING NEWS" band, the desk, the IST time and newsedition.in are the branding.
 */
import type { AlertLang } from './xelection'

export const POSTER_WIDTH = 1080
export const POSTER_HEIGHT = 1350

/** The band at the top, in the poster's language. */
export function bandText(lang: AlertLang): string {
  return lang === 'hi' ? 'ब्रेकिंग न्यूज़' : 'BREAKING NEWS'
}

const DESK_LABELS: Record<string, { en: string; hi: string }> = {
  india: { en: 'INDIA', hi: 'देश' },
  world: { en: 'WORLD', hi: 'दुनिया' },
  politics: { en: 'POLITICS', hi: 'राजनीति' },
  business: { en: 'BUSINESS', hi: 'बिज़नेस' },
  entertainment: { en: 'ENTERTAINMENT', hi: 'मनोरंजन' },
  sports: { en: 'SPORTS', hi: 'खेल' },
  technology: { en: 'TECH', hi: 'टेक' },
  state: { en: 'STATES', hi: 'राज्य' },
  governance: { en: 'INDIA', hi: 'देश' },
  'haryana-news': { en: 'HARYANA', hi: 'हरियाणा' },
  'uttar-pradesh-news': { en: 'UTTAR PRADESH', hi: 'उत्तर प्रदेश' },
  'delhi-news': { en: 'DELHI', hi: 'दिल्ली' },
  'maharashtra-news': { en: 'MAHARASHTRA', hi: 'महाराष्ट्र' },
  'karnataka-news': { en: 'KARNATAKA', hi: 'कर्नाटक' },
  'tamil-nadu-news': { en: 'TAMIL NADU', hi: 'तमिलनाडु' },
  'kerala-news': { en: 'KERALA', hi: 'केरल' },
  election: { en: 'ELECTION', hi: 'चुनाव' },
}

/** The small desk label under the band ("WORLD" / "दुनिया"), or null when the desk is not known. */
export function deskLabel(desk: string | null | undefined, lang: AlertLang): string | null {
  if (!desk) return null
  const hit = DESK_LABELS[desk]
  return hit ? hit[lang] : null
}

const MONTHS_EN = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const MONTHS_HI = ['जनवरी', 'फ़रवरी', 'मार्च', 'अप्रैल', 'मई', 'जून', 'जुलाई', 'अगस्त', 'सितंबर', 'अक्टूबर', 'नवंबर', 'दिसंबर']

/** "24 Dec 2026 · 8:10 PM IST" / "24 दिसंबर 2026 · रात 8:10 बजे", always India time. */
export function posterTime(at: Date, lang: AlertLang): string {
  const ist = new Date(at.getTime() + 330 * 60_000)
  const d = ist.getUTCDate()
  const m = ist.getUTCMonth()
  const y = ist.getUTCFullYear()
  const h24 = ist.getUTCHours()
  const min = String(ist.getUTCMinutes()).padStart(2, '0')
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12
  if (lang === 'hi') {
    const part = h24 < 4 ? 'रात' : h24 < 12 ? 'सुबह' : h24 < 16 ? 'दोपहर' : h24 < 19 ? 'शाम' : 'रात'
    return `${d} ${MONTHS_HI[m]} ${y} · ${part} ${h12}:${min} बजे`
  }
  return `${d} ${MONTHS_EN[m]} ${y} · ${h12}:${min} ${h24 < 12 ? 'AM' : 'PM'} IST`
}

/**
 * The headline as it goes on the poster: the checked alert line without the "BREAKING:" / "ब्रेकिंग:" lead (the band says it),
 * without hashtags, the helpline line and links. Never reworded.
 */
export function posterHeadline(line: string): string {
  return line
    .replace(/^\s*(BREAKING|ब्रेकिंग)\s*[:：]\s*/i, '')
    .replace(/https?:\/\/\S+/g, '')
    .replace(/(^|\s)#[\p{L}\p{N}_]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

/** Headline type size (px) by length: short lines big, long ones still fit the text area. The drawing shrinks further if needed. */
export function headlineSize(text: string): number {
  const n = [...text].length
  if (n <= 50) return 96
  if (n <= 80) return 86
  if (n <= 110) return 78
  if (n <= 150) return 70
  if (n <= 200) return 62
  return 56
}

/** The helpline under a suicide story, on the poster too (xcare.ts). */
export function posterHelpline(lang: AlertLang): string {
  return lang === 'hi' ? 'मदद चाहिए? टेली-मानस हेल्पलाइन: 14416 (मुफ़्त, 24x7)' : 'Need support? Tele-MANAS helpline: 14416 (free, 24x7)'
}

/** Pango markup needs &, < and > escaped. */
export function escapeMarkup(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}
