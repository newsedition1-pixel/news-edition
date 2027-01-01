import sharp from 'sharp'
import path from 'path'
import {
  POSTER_HEIGHT as H,
  POSTER_WIDTH as W,
  bandText,
  deskLabel,
  escapeMarkup,
  headlineSize,
  posterHeadline,
  posterHelpline,
  posterTime,
} from './breakingPosterLayout'
import type { AlertLang } from './xelection'

/**
 * Draws the breaking-news poster (1080x1350 PNG) with sharp. Text goes through Pango and HarfBuzz, so Hindi matras and conjuncts are
 * shaped correctly, with the Noto Sans Devanagari files in src/assets/fonts (SIL Open Font License; they carry Latin letters too).
 * Takes about a second on a Vercel function; no browser, no outside service.
 */

const FONT_DIR = path.join(process.cwd(), 'src/assets/fonts')
const BOLD = path.join(FONT_DIR, 'NotoSansDevanagari_800ExtraBold.ttf')
const SEMI = path.join(FONT_DIR, 'NotoSansDevanagari_600SemiBold.ttf')

export const C = { red: '#E11D2E', redDark: '#9F1020', white: '#FFFFFF', navy: '#0B1120', grey: '#AAB4C8', gold: '#F5B83D' }
const PAD = 80

export interface PosterInput {
  /** The checked alert line (English for X, Hindi for Facebook); "BREAKING:" and hashtags are dropped. */
  line: string
  lang: AlertLang
  /** Desk slug (lib/news/desks.ts) or 'election'; shown as a small label. */
  desk?: string | null
  at: Date
  /** A suicide story: the Tele-MANAS line goes on the poster too. */
  helpline?: boolean
}

export type TextImage = { input: Buffer; width: number; height: number }

export async function text(markup: string, opts: { size: number; bold?: boolean; width?: number; align?: 'left' | 'centre'; spacing?: number }): Promise<TextImage> {
  const family = opts.bold === false ? 'Noto Sans Devanagari SemiBold' : 'Noto Sans Devanagari ExtraBold'
  const img = sharp({
    text: {
      text: markup,
      font: `${family} ${opts.size}`,
      fontfile: opts.bold === false ? SEMI : BOLD,
      dpi: 72,
      rgba: true,
      ...(opts.width ? { width: opts.width, wrap: 'word-char' as const } : {}),
      align: opts.align === 'centre' ? 'centre' : 'left',
      ...(opts.spacing !== undefined ? { spacing: opts.spacing } : {}),
    },
  }).png()
  const { data, info } = await img.toBuffer({ resolveWithObject: true })
  return { input: data, width: info.width, height: info.height }
}

export const span = (colour: string, s: string) => `<span foreground="${colour}">${escapeMarkup(s)}</span>`

function background(helpline: boolean): Buffer {
  const footerTop = H - 120
  return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">
  <defs>
    <radialGradient id="bg" cx="0.85" cy="0.12" r="1.1">
      <stop offset="0" stop-color="#3a0d16"/>
      <stop offset="0.35" stop-color="#131a30"/>
      <stop offset="0.7" stop-color="#0b1120"/>
      <stop offset="1" stop-color="#04070f"/>
    </radialGradient>
    <linearGradient id="red" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${C.red}"/><stop offset="1" stop-color="${C.redDark}"/></linearGradient>
  </defs>
  <rect width="${W}" height="${H}" fill="url(#bg)"/>
  <rect x="0" y="0" width="16" height="${H}" fill="url(#red)"/>
  ${helpline ? `<rect x="${PAD}" y="${footerTop - 96}" width="${W - PAD * 2}" height="70" rx="10" fill="rgba(255,255,255,0.08)"/>` : ''}
  <rect x="0" y="${footerTop}" width="${W}" height="120" fill="rgba(4,7,15,0.88)"/>
  <rect x="0" y="${footerTop}" width="${W}" height="5" fill="url(#red)"/>
</svg>`)
}

export async function renderBreakingPoster(input: PosterInput): Promise<Buffer> {
  const { lang } = input
  const headline = posterHeadline(input.line)
  const layers: sharp.OverlayOptions[] = []
  const footerTop = H - 120

  // Logo: NEWS on red, EDITION on white, as on the quote cards.
  const news = await text(span(C.white, 'NEWS'), { size: 40 })
  const edition = await text(span(C.navy, 'EDITION'), { size: 40 })
  const boxH = news.height + 22
  const logoSvg = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${news.width + edition.width + 68}" height="${boxH}">
    <rect width="${news.width + 34}" height="${boxH}" fill="${C.red}"/><rect x="${news.width + 34}" width="${edition.width + 34}" height="${boxH}" fill="${C.white}"/></svg>`)
  const logoTop = 70
  layers.push({ input: logoSvg, left: PAD, top: logoTop })
  layers.push({ input: news.input, left: PAD + 17, top: logoTop + 11 })
  layers.push({ input: edition.input, left: PAD + news.width + 34 + 17, top: logoTop + 11 })

  // Date and time on the right of the logo row.
  const when = await text(span(C.grey, posterTime(input.at, lang)), { size: 28, bold: false })
  layers.push({ input: when.input, left: W - PAD - when.width, top: logoTop + Math.round((boxH - when.height) / 2) })

  // The red BREAKING NEWS band with a white dot.
  const band = await text(span(C.white, bandText(lang)), { size: lang === 'hi' ? 58 : 56 })
  const bandTop = 220
  const bandH = band.height + 36
  const bandW = band.width + 130
  layers.push({
    input: Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${bandW}" height="${bandH}">
      <defs><linearGradient id="r" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="${C.red}"/><stop offset="1" stop-color="${C.redDark}"/></linearGradient></defs>
      <rect width="${bandW}" height="${bandH}" rx="8" fill="url(#r)"/>
      <circle cx="46" cy="${bandH / 2}" r="15" fill="${C.white}"/><circle cx="46" cy="${bandH / 2}" r="24" fill="none" stroke="${C.white}" stroke-opacity="0.45" stroke-width="4"/></svg>`),
    left: PAD,
    top: bandTop,
  })
  layers.push({ input: band.input, left: PAD + 92, top: bandTop + 18 })

  // Desk label in gold with a short rule.
  let y = bandTop + bandH + 44
  const label = deskLabel(input.desk, lang)
  if (label) {
    const lab = await text(span(C.gold, label), { size: 34 })
    layers.push({ input: Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="70" height="8"><rect width="70" height="8" rx="2" fill="${C.gold}"/></svg>`), left: PAD, top: y + Math.round(lab.height / 2) - 4 })
    layers.push({ input: lab.input, left: PAD + 90, top: y })
    y += lab.height + 40
  }

  // The headline: as big as fits between the label and the footer.
  const helpTop = footerTop - 96
  const room = (input.helpline ? helpTop - 30 : footerTop - 40) - y
  let size = headlineSize(headline)
  let head = await text(span(C.white, headline), { size, width: W - PAD * 2, spacing: Math.round(size * 0.28) })
  while (head.height > room && size > 40) {
    size -= 4
    head = await text(span(C.white, headline), { size, width: W - PAD * 2, spacing: Math.round(size * 0.28) })
  }
  // Sit the headline a little above the middle of its area, so short lines do not float at the top.
  const slack = Math.max(0, room - head.height)
  layers.push({ input: head.input, left: PAD, top: y + Math.round(slack * 0.35) })

  if (input.helpline) {
    const help = await text(span(C.white, posterHelpline(lang)), { size: 28, bold: false })
    layers.push({ input: help.input, left: Math.round((W - help.width) / 2), top: helpTop + Math.round((70 - help.height) / 2) })
  }

  // Footer: the site address.
  const site = await text(`${span(C.red, '●')}  ${span(C.white, 'newsedition.in')}`, { size: 36 })
  layers.push({ input: site.input, left: PAD, top: footerTop + Math.round((120 - site.height) / 2) + 2 })
  const more = await text(span(C.grey, lang === 'hi' ? 'अपडेट के लिए जुड़े रहें' : 'Follow for updates'), { size: 28, bold: false })
  layers.push({ input: more.input, left: W - PAD - more.width, top: footerTop + Math.round((120 - more.height) / 2) + 2 })

  return sharp(background(!!input.helpline)).composite(layers).png({ compressionLevel: 9 }).toBuffer()
}
