import { test } from 'node:test'
import assert from 'node:assert/strict'
import { buildImageCredit, classifyLicense, COVER_STYLE_RULES, coverNoteHtml, coverPromptFor, imageKey, isPublicHttpsUrl, isSiteDefaultImage, looksLikeLogoShape, looksLikePlaceholderImage, parseCommonsPages, PORTRAIT_SHAPE, relevantImages, safeCoverPrompt } from './images'

const meta = (license: string, artist = 'Jane <a href="x">Doe</a>', description = 'Narendra Modi addressing a rally in Hisar') => ({
  LicenseShortName: { value: license },
  UsageTerms: { value: license },
  LicenseUrl: { value: 'https://creativecommons.org/licenses/by-sa/4.0' },
  Artist: { value: artist },
  ImageDescription: { value: description },
})
const page = (title: string, license: string, over: Record<string, unknown> = {}, description?: string) => ({
  title,
  imageinfo: [{ url: 'https://upload.wikimedia.org/a.jpg', thumburl: 'https://upload.wikimedia.org/thumb/a.jpg', thumbwidth: 1600, thumbheight: 900, width: 3000, height: 2000, mime: 'image/jpeg', descriptionurl: 'https://commons.wikimedia.org/wiki/File:A.jpg', extmetadata: meta(license, undefined, description), ...over }],
})

test('licence classification', () => {
  assert.deepEqual(classifyLicense('CC BY-SA 4.0'), { ok: true, attribution: true })
  assert.deepEqual(classifyLicense('CC BY 2.0'), { ok: true, attribution: true })
  assert.deepEqual(classifyLicense('Public domain'), { ok: true, attribution: false })
  assert.deepEqual(classifyLicense('CC0'), { ok: true, attribution: false })
  assert.equal(classifyLicense('CC BY-NC 4.0').ok, false)
  assert.equal(classifyLicense('CC BY-ND 2.0').ok, false)
  assert.equal(classifyLicense('Fair use').ok, false)
  assert.equal(classifyLicense('').ok, false)
  assert.equal(classifyLicense('Some custom licence').ok, false)
})

test('only licensed, wide, large JPEG/PNG files are kept', () => {
  const kept = parseCommonsPages([
    page('File:Modi_Hisar_rally.jpg', 'CC BY-SA 4.0'),
    page('File:Nc_photo.jpg', 'CC BY-NC 4.0'),
    page('File:Tiny.jpg', 'CC BY 4.0', { width: 400, height: 300 }),
    page('File:Portrait.jpg', 'CC BY 4.0', { width: 1000, height: 1600 }),
    page('File:Diagram.svg', 'CC BY 4.0', { mime: 'image/svg+xml' }),
  ])
  assert.equal(kept.length, 1)
  assert.equal(kept[0].title, 'Modi Hisar rally')
  assert.equal(kept[0].author, 'Jane Doe')
  assert.equal(kept[0].attributionRequired, true)
})

test('a portrait photo of a person is accepted only with the relaxed shape, and is marked portrait', () => {
  const portrait = (title: string, over: Record<string, unknown> = {}) => page(title, 'CC BY 3.0', { width: 585, height: 807, thumbwidth: 1600, thumbheight: 2207, ...over }, 'Sara Ali Khan at an event')
  const pages = [portrait('File:Sara_Ali_Khan_at_event.jpg'), portrait('File:Sara_small.jpg', { width: 375, height: 504 }), portrait('File:Sara_tall_thin.jpg', { width: 500, height: 1200 })]
  assert.equal(parseCommonsPages(pages).length, 0)
  const { minWidth, ...shape } = PORTRAIT_SHAPE
  const kept = parseCommonsPages(pages, minWidth, shape)
  assert.equal(kept.length, 1)
  assert.equal(kept[0].portrait, true)
  assert.equal(kept[0].width, 585)
  assert.equal(kept[0].height, 807)
  assert.equal(parseCommonsPages([page('File:Modi_Hisar_rally.jpg', 'CC BY-SA 4.0')])[0].portrait, false)
})

test('a photo must show the named person: whole words, whole name, one person ranks first', () => {
  const imgs = parseCommonsPages(
    [
      page('File:Shah_Rukh_Khan_at_event.jpg', 'CC BY 3.0', {}, 'Shah Rukh Khan at an event'),
      page('File:Sarah_Khan_at_event.jpg', 'CC BY 3.0', {}, 'Sarah Khan at an event'),
      page('File:SSR_&_Sara_Ali_Khan_in_Kedarnath.jpg', 'CC BY 3.0', {}, 'Two actors'),
      page('File:Sara_Ali_Khan_at_the_gym.jpg', 'CC BY 3.0', {}, 'Sara Ali Khan at the gym'),
    ],
  )
  const hits = relevantImages(imgs, ['Sara Ali Khan', 'Ibrahim Ali Khan']).map((i) => i.title)
  assert.deepEqual(hits, ['Sara Ali Khan at the gym', 'SSR & Sara Ali Khan in Kedarnath'])
  assert.equal(relevantImages(imgs, ['Shah Rukh Khan']).length, 1)
})

test('an image must actually mention the story subject', () => {
  const images = parseCommonsPages([page('File:Modi_Hisar_rally.jpg', 'CC BY-SA 4.0'), page('File:Random_beach.jpg', 'CC BY 4.0', {}, 'Sunset over a quiet beach')])
  assert.equal(relevantImages(images, ['Narendra Modi', 'Hisar']).length, 1)
  assert.equal(relevantImages(images, ['Amitabh Bachchan']).length, 0)
  assert.equal(relevantImages(images, ['India']).length, 0)
})

test('credit line names the author, licence and Commons', () => {
  const [img] = parseCommonsPages([page('File:Modi_Hisar_rally.jpg', 'CC BY-SA 4.0')])
  const credit = buildImageCredit(img)
  assert.match(credit, /by Jane Doe/)
  assert.match(credit, /CC BY-SA 4\.0/)
  assert.match(credit, /via Wikimedia Commons/)
  assert.match(credit, /file photo/)
})

test('a Commons photo that needs attribution keeps its credit line; public domain and publisher photos carry none', () => {
  const [cc] = parseCommonsPages([page('File:Modi_Hisar_rally.jpg', 'CC BY-SA 4.0')])
  const [pd] = parseCommonsPages([page('File:Modi_Hisar_rally.jpg', 'Public domain')])
  assert.match(coverNoteHtml('commons', cc), /Cover image \(file photo\)/)
  assert.equal(coverNoteHtml('commons', pd), '')
  assert.equal(coverNoteHtml('commons'), '')
  assert.equal(coverNoteHtml('publisher'), '')
})

test('site logos, placeholders and vector/gif images are not news photos', () => {
  assert.equal(looksLikePlaceholderImage('https://www.thehindu.com/static/theme/default/base/img/thehindu-logo.png'), true)
  assert.equal(looksLikePlaceholderImage('https://example.com/images/default-og-image.jpg'), true)
  assert.equal(looksLikePlaceholderImage('https://example.com/a/b.svg?x=1'), true)
  assert.equal(looksLikePlaceholderImage(null), true)
  assert.equal(looksLikePlaceholderImage('https://th-i.thgim.com/public/incoming/abc123/article9999.ece/alternates/LANDSCAPE_1200/IMG_Rate.jpg'), false)
})

test('theme and static asset paths and share-image names are placeholders, real photo paths are not', () => {
  assert.equal(looksLikePlaceholderImage('https://th.thgim.com/static/theme/default/base/img/thehindu-share.png'), true)
  assert.equal(looksLikePlaceholderImage('https://www.example.com/theme/images/default.jpg'), true)
  assert.equal(looksLikePlaceholderImage('https://www.example.com/images/og-image.jpg'), true)
  assert.equal(looksLikePlaceholderImage('https://www.example.com/assets/masthead-1200.jpg'), true)
  assert.equal(looksLikePlaceholderImage('https://th.thgim.com/news/national/pm-modi/article12345.ece/alternates/LANDSCAPE_1200/Modi.jpg'), false)
  assert.equal(looksLikePlaceholderImage('https://images.scroll.in/large/static/uploads/2026/11/court.jpg'), false)
  assert.equal(looksLikePlaceholderImage('https://static.toiimg.com/thumb/msid-123/123.jpg'), false)
})

test('the publisher site-wide share image is recognised whatever its query string', () => {
  assert.equal(imageKey('https://www.thehindu.com/img/share.jpg?w=1200'), 'thehindu.com/img/share.jpg')
  assert.equal(isSiteDefaultImage('https://thehindu.com/img/share.jpg?x=1', 'https://www.thehindu.com/img/share.jpg'), true)
  assert.equal(isSiteDefaultImage('https://thehindu.com/img/story-photo.jpg', 'https://www.thehindu.com/img/share.jpg'), false)
  assert.equal(isSiteDefaultImage('https://thehindu.com/img/share.jpg', null), false)
  assert.equal(isSiteDefaultImage(null, 'https://www.thehindu.com/img/share.jpg'), false)
})

test('logo and banner shapes are rejected, news photo shapes are kept', () => {
  assert.equal(looksLikeLogoShape(1200, 675), false)
  assert.equal(looksLikeLogoShape(1200, 630), false)
  assert.equal(looksLikeLogoShape(800, 1000), false)
  assert.equal(looksLikeLogoShape(1600, 300 - 1), true)
  assert.equal(looksLikeLogoShape(2400, 600), true)
  assert.equal(looksLikeLogoShape(600, 1400), true)
  assert.equal(looksLikeLogoShape(null, null), false)
})

test('the neutral illustration prompt has no people, no text and names the desk', () => {
  const p = safeCoverPrompt('world-news')
  assert.match(p, /world news/)
  assert.match(p, /no people/)
  assert.match(p, /no text/)
  assert.match(safeCoverPrompt(null), /news story/)
})

test('the cover prompt keeps the story scene, adds the style rules and fits the 900-character limit', () => {
  const scene = 'A mehndi-lit courtyard at night: marigold garlands on pillars, a bright mustard-yellow lehenga and a cream sherwani seen from behind, guests clapping in a circle, warm fairy lights.'
  const p = coverPromptFor(scene, 'Some headline', 'entertainment')
  assert.ok(p.startsWith(scene))
  assert.ok(p.endsWith(COVER_STYLE_RULES))
  assert.match(p, /not a photograph/)
  assert.match(p, /resemble a real or famous person/)
  assert.ok(p.length <= 900)
})

test('a long cover scene is cut at a word and the style rules are never cut', () => {
  const long = 'courtyard with lamps and garlands '.repeat(60)
  const p = coverPromptFor(long, 'Headline', null)
  assert.ok(p.length <= 900)
  assert.ok(p.endsWith(COVER_STYLE_RULES))
  assert.doesNotMatch(p, /garlan\.? Style/)
})

test('a missing, tiny or headline-only cover scene is rebuilt from the headline', () => {
  const title = 'Sara Ali Khan wears Kedarnath yellow, dances at a friend wedding'
  for (const weak of [undefined, '', 'wedding', title]) {
    const p = coverPromptFor(weak, title, 'entertainment')
    assert.match(p, /specific scene/)
    assert.match(p, /entertainment (story|news story)/)
    assert.match(p, /no named or recognisable person/)
    assert.doesNotMatch(p, /Sara|Khan|Ibrahim|Kedarnath/)
    assert.ok(p.endsWith(COVER_STYLE_RULES))
    assert.ok(p.length <= 900)
  }
})

test('only https URLs on a public host may be downloaded by the server', () => {
  assert.equal(isPublicHttpsUrl('https://th-i.thgim.com/public/a.jpg'), true)
  assert.equal(isPublicHttpsUrl('http://th-i.thgim.com/public/a.jpg'), false)
  assert.equal(isPublicHttpsUrl('https://localhost/a.jpg'), false)
  assert.equal(isPublicHttpsUrl('https://intranet/a.jpg'), false)
  assert.equal(isPublicHttpsUrl('https://127.0.0.1/a.jpg'), false)
  assert.equal(isPublicHttpsUrl('https://169.254.169.254/latest/meta-data'), false)
  assert.equal(isPublicHttpsUrl('https://[::1]/a.jpg'), false)
  assert.equal(isPublicHttpsUrl('https://user:pw@example.com/a.jpg'), false)
  assert.equal(isPublicHttpsUrl('https://example.com:8443/a.jpg'), false)
  assert.equal(isPublicHttpsUrl('https://printer.local/a.jpg'), false)
  assert.equal(isPublicHttpsUrl('not a url'), false)
  assert.equal(isPublicHttpsUrl(null), false)
})

test('photo covers get no credit line (28 Nov 2026), the AI illustration keeps its label', () => {
  assert.equal(coverNoteHtml('commons'), '')
  assert.equal(coverNoteHtml('publisher'), '')
  const label = coverNoteHtml('generated')
  assert.match(label, /AI-generated illustration, not a photograph/)
  assert.match(label, /^<p><em>Cover image:/)
})
