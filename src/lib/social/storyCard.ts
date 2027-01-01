import sharp from 'sharp'
import { C, span, text } from './breakingPoster'
import { bandText, deskLabel, headlineSize, posterHeadline, posterTime } from './breakingPosterLayout'

/**
 * Full-height pictures (1080x1920 JPEG, as Instagram wants them) for stories that are not a video. Instagram and Facebook lay the
 * account's name over the top and the reply box over the bottom of a story, so words stay between SAFE_TOP and SAFE_BOTTOM.
 */
const W = 1080
const H = 1920
const PAD = 80
const SAFE_TOP = 250
const SAFE_BOTTOM = 1620

const svg = (w: number, h: number, body: string) => Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}">${body}</svg>`)
const jpeg = (img: sharp.Sharp) => img.flatten({ background: C.navy }).jpeg({ quality: 90, chromaSubsampling: '4:4:4' }).toColourspace('srgb').toBuffer()

/** A breaking flash as a story: the checked Hindi line, never reworded, in the breaking poster's look. */
export async function breakingStoryCard(input: { line: string; desk?: string | null; at: Date }): Promise<Buffer> {
  const layers: sharp.OverlayOptions[] = []
  const news = await text(span(C.white, 'NEWS'), { size: 46 })
  const edition = await text(span(C.navy, 'EDITION'), { size: 46 })
  const boxH = news.height + 24
  const wNews = news.width + 38
  const wEdition = edition.width + 38
  layers.push({ input: svg(wNews + wEdition, boxH, `<rect width="${wNews}" height="${boxH}" fill="${C.red}"/><rect x="${wNews}" width="${wEdition}" height="${boxH}" fill="${C.white}"/>`), left: PAD, top: SAFE_TOP })
  layers.push({ input: news.input, left: PAD + 19, top: SAFE_TOP + 12 }, { input: edition.input, left: PAD + wNews + 19, top: SAFE_TOP + 12 })

  const band = await text(span(C.white, bandText('hi')), { size: 70 })
  const bandTop = SAFE_TOP + boxH + 90
  const bandH = band.height + 44
  const bandW = band.width + 156
  layers.push({
    input: svg(bandW, bandH, `<defs><linearGradient id="r" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="${C.red}"/><stop offset="1" stop-color="${C.redDark}"/></linearGradient></defs>
      <rect width="${bandW}" height="${bandH}" rx="8" fill="url(#r)"/><circle cx="54" cy="${bandH / 2}" r="17" fill="${C.white}"/><circle cx="54" cy="${bandH / 2}" r="27" fill="none" stroke="${C.white}" stroke-opacity="0.45" stroke-width="4"/>`),
    left: PAD, top: bandTop,
  })
  layers.push({ input: band.input, left: PAD + 108, top: bandTop + 22 })

  let y = bandTop + bandH + 60
  const label = deskLabel(input.desk, 'hi')
  if (label) {
    const lab = await text(span(C.gold, label), { size: 42 })
    layers.push({ input: svg(70, 8, `<rect width="70" height="8" rx="2" fill="${C.gold}"/>`), left: PAD, top: y + Math.round(lab.height / 2) - 4 }, { input: lab.input, left: PAD + 90, top: y })
    y += lab.height + 50
  }

  const when = await text(span(C.grey, posterTime(input.at, 'hi')), { size: 36, bold: false })
  const whenTop = SAFE_BOTTOM - when.height
  const headline = posterHeadline(input.line)
  const room = whenTop - 70 - y
  let size = headlineSize(headline) + 16
  const draw = () => text(span(C.white, headline), { size, width: W - PAD * 2, spacing: Math.round(size * 0.28) })
  let head = await draw()
  while (head.height > room && size > 44) {
    size -= 4
    head = await draw()
  }
  layers.push({ input: head.input, left: PAD, top: y + Math.round(Math.max(0, room - head.height) * 0.3) })
  layers.push({ input: svg(W - PAD * 2, 3, `<rect width="${W - PAD * 2}" height="3" fill="${C.white}" fill-opacity="0.18"/>`), left: PAD, top: whenTop - 36 })
  layers.push({ input: when.input, left: PAD, top: whenTop })
  const site = await text(`${span(C.red, '●')}  ${span(C.white, 'newsedition.in')}`, { size: 38 })
  layers.push({ input: site.input, left: W - PAD - site.width, top: whenTop + Math.round((when.height - site.height) / 2) })

  const background = svg(W, H, `<defs><radialGradient id="bg" cx="0.85" cy="0.12" r="1.1"><stop offset="0" stop-color="#3a0d16"/><stop offset="0.35" stop-color="#131a30"/><stop offset="0.7" stop-color="#0b1120"/><stop offset="1" stop-color="#04070f"/></radialGradient>
    <linearGradient id="red" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${C.red}"/><stop offset="1" stop-color="${C.redDark}"/></linearGradient></defs>
    <rect width="${W}" height="${H}" fill="url(#bg)"/><rect width="16" height="${H}" fill="url(#red)"/>`)
  return jpeg(sharp(background).composite(layers))
}

/** A package too long for a story: its own cover, with a line that the whole video is on the profile. */
export async function coverStoryCard(cover: Buffer): Promise<Buffer> {
  const words = await text(span(C.navy, 'पूरा वीडियो हमारी प्रोफ़ाइल पर देखें'), { size: 44 })
  const h = words.height + 52
  const w = words.width + 150
  const left = Math.round((W - w) / 2)
  // Under the cover's own words, which end by y 1670 (newsroom/package/cover.py).
  const top = 1700
  return jpeg(sharp(cover).resize(W, H, { fit: 'cover' }).composite([
    { input: svg(w, h, `<rect width="${w}" height="${h}" rx="${h / 2}" fill="${C.white}"/><circle cx="${h / 2 + 8}" cy="${h / 2}" r="${h / 2 - 16}" fill="${C.red}"/><path d="M ${h / 2} ${h / 2 - 15} L ${h / 2 + 24} ${h / 2} L ${h / 2} ${h / 2 + 15} Z" fill="${C.white}"/>`), left, top },
    { input: words.input, left: left + 108, top: top + 26 },
  ]))
}
