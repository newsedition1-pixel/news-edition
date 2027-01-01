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

/** The wordmark and the red band at the top of a drawn story; `y` is where the text under them may begin. */
async function masthead(band: string): Promise<{ layers: sharp.OverlayOptions[]; y: number }> {
  const layers: sharp.OverlayOptions[] = []
  const news = await text(span(C.white, 'NEWS'), { size: 46 })
  const edition = await text(span(C.navy, 'EDITION'), { size: 46 })
  const boxH = news.height + 24
  const wNews = news.width + 38
  const wEdition = edition.width + 38
  layers.push({ input: svg(wNews + wEdition, boxH, `<rect width="${wNews}" height="${boxH}" fill="${C.red}"/><rect x="${wNews}" width="${wEdition}" height="${boxH}" fill="${C.white}"/>`), left: PAD, top: SAFE_TOP })
  layers.push({ input: news.input, left: PAD + 19, top: SAFE_TOP + 12 }, { input: edition.input, left: PAD + wNews + 19, top: SAFE_TOP + 12 })

  const words = await text(span(C.white, band), { size: 70 })
  const bandTop = SAFE_TOP + boxH + 90
  const bandH = words.height + 44
  const bandW = words.width + 156
  layers.push({
    input: svg(bandW, bandH, `<defs><linearGradient id="r" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="${C.red}"/><stop offset="1" stop-color="${C.redDark}"/></linearGradient></defs>
      <rect width="${bandW}" height="${bandH}" rx="8" fill="url(#r)"/><circle cx="54" cy="${bandH / 2}" r="17" fill="${C.white}"/><circle cx="54" cy="${bandH / 2}" r="27" fill="none" stroke="${C.white}" stroke-opacity="0.45" stroke-width="4"/>`),
    left: PAD, top: bandTop,
  })
  layers.push({ input: words.input, left: PAD + 108, top: bandTop + 22 })
  return { layers, y: bandTop + bandH + 60 }
}

/** The dark ground of the breaking poster, with its red edge. */
const ground = () => svg(W, H, `<defs><radialGradient id="bg" cx="0.85" cy="0.12" r="1.1"><stop offset="0" stop-color="#3a0d16"/><stop offset="0.35" stop-color="#131a30"/><stop offset="0.7" stop-color="#0b1120"/><stop offset="1" stop-color="#04070f"/></radialGradient>
    <linearGradient id="red" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${C.red}"/><stop offset="1" stop-color="${C.redDark}"/></linearGradient></defs>
    <rect width="${W}" height="${H}" fill="url(#bg)"/><rect width="16" height="${H}" fill="url(#red)"/>`)

/** The biggest type in which the words fit the room. */
async function fitted(words: string, from: number, room: number, least = 44) {
  let size = from
  const draw = () => text(span(C.white, words), { size, width: W - PAD * 2, spacing: Math.round(size * 0.28) })
  let img = await draw()
  while (img.height > room && size > least) {
    size -= 4
    img = await draw()
  }
  return img
}

/** A breaking flash as a story: the checked Hindi line, never reworded, in the breaking poster's look. */
export async function breakingStoryCard(input: { line: string; desk?: string | null; at: Date }): Promise<Buffer> {
  const { layers, y: top } = await masthead(bandText('hi'))
  let y = top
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
  const head = await fitted(headline, headlineSize(headline) + 16, room)
  layers.push({ input: head.input, left: PAD, top: y + Math.round(Math.max(0, room - head.height) * 0.3) })
  layers.push({ input: svg(W - PAD * 2, 3, `<rect width="${W - PAD * 2}" height="3" fill="${C.white}" fill-opacity="0.18"/>`), left: PAD, top: whenTop - 36 })
  layers.push({ input: when.input, left: PAD, top: whenTop })
  const site = await text(`${span(C.red, '●')}  ${span(C.white, 'newsedition.in')}`, { size: 38 })
  layers.push({ input: site.input, left: W - PAD - site.width, top: whenTop + Math.round((when.height - site.height) / 2) })
  return jpeg(sharp(ground()).composite(layers))
}

const WHOLE_VIDEO = 'पूरा वीडियो हमारी प्रोफ़ाइल पर देखें'

/** The white button-like line that says where the whole video is. */
async function wholeVideoLine(top: number, at?: number): Promise<sharp.OverlayOptions[]> {
  const words = await text(span(C.navy, WHOLE_VIDEO), { size: 44 })
  const h = words.height + 52
  const w = words.width + 150
  const left = at ?? Math.round((W - w) / 2)
  return [
    { input: svg(w, h, `<rect width="${w}" height="${h}" rx="${h / 2}" fill="${C.white}"/><circle cx="${h / 2 + 8}" cy="${h / 2}" r="${h / 2 - 16}" fill="${C.red}"/><path d="M ${h / 2} ${h / 2 - 15} L ${h / 2 + 24} ${h / 2} L ${h / 2} ${h / 2 + 15} Z" fill="${C.white}"/>`), left, top },
    { input: words.input, left: left + 108, top: top + 26 },
  ]
}

/**
 * An agency package too long for a story: its headline on the plain ground. Its Reel cover is not used: that one is drawn over a
 * blurred frame of the Reel, and the frame's own headline and logo show through (1 Jan 2027).
 */
export async function packageStoryCard(input: { title: string }): Promise<Buffer> {
  const { layers, y } = await masthead('ख़बर')
  const headline = posterHeadline(input.title)
  const button = await wholeVideoLine(SAFE_BOTTOM - 110, PAD)
  const room = SAFE_BOTTOM - 110 - 110 - y
  const head = await fitted(headline, headlineSize(headline) + 44, room)
  const top = y + Math.round(Math.max(0, room - head.height) * 0.4)
  layers.push({ input: head.input, left: PAD, top }, { input: svg(180, 10, `<rect width="180" height="10" rx="2" fill="${C.gold}"/>`), left: PAD, top: top + head.height + 46 })
  return jpeg(sharp(ground()).composite([...layers, ...button]))
}

/** A 3D package too long for a story: its own cover (newsroom/package/cover.py, drawn for it, no video frame behind), with the line. */
export async function coverStoryCard(cover: Buffer): Promise<Buffer> {
  // Under the cover's own words, which end by y 1670.
  return jpeg(sharp(cover).resize(W, H, { fit: 'cover' }).composite(await wholeVideoLine(1700)))
}
