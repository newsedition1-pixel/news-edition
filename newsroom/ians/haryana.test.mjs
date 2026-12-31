import test from 'node:test'
import assert from 'node:assert/strict'
import { haryanaPlace, haryanaScore, haryanaStories, haryanaTexts, neverTell, privateText, sameStory, sharePictures, shotsFrom, storySlug } from './haryana.mjs'
import { storyFile } from './haryana-package.mjs'

const now = Date.parse('2026-12-31T02:00:00Z')
const clip = (title, text = '', at = now - 3_600_000, more = {}) => ({ title, text, at, name: title.slice(0, 20), fields: '', files: [], ...more })

test('a story is Haryana news by its headline, or by its text when no other state leads', () => {
  assert.equal(haryanaPlace(clip('सोनीपत में बेखौफ थार सवार, ASI ने रुकने का इशारा किया तो गुस्से में कुचला पैर')), 'सोनीपत')
  assert.equal(haryanaPlace(clip('ट्रक को बचाने के चक्कर में पेड़ से टकराई कार', 'हरियाणा के अंबाला में...')), 'अंबाला')
  assert.equal(haryanaPlace(clip('दिल्ली से यूपी-हरियाणा तक कोहरे का कहर')), 'हरियाणा')
  assert.equal(haryanaPlace(clip('पहलवान विनेश फोगाट को तगड़ा झटका')), 'हरियाणा')
  // Seen on the wire in December 2026: none of these is Haryana news.
  assert.equal(haryanaPlace(clip('कुल्लू फेस्टिवल ऑफ स्पीड के आखिरी दिन भी दिखा रोमांच', 'हरियाणा और पंजाब से आए राइडर्स')), '')
  assert.equal(haryanaPlace(clip('मुजफ्फरनगर में दो शव मिलने से सनसनी', 'पानीपत के रास्ते')), '')
  assert.equal(haryanaPlace(clip('कड़ाके की ठंड और घने कोहरे का डबल अटैक, विजिबिलिटी घटी')), '')
  assert.equal(haryanaPlace(clip('फिल्मी सितारों से सजी स्क्रीनिंग, रणदीप हुड्डा पहुंचे')), '')
})

test('stories an automatic package never tells', () => {
  for (const t of ['हिसार में नाबालिग से छेड़छाड़', 'करनाल में युवक ने की आत्महत्या', 'नूंह में दो समुदाय में दंगा', 'पानीपत में मंदिर पर पथराव']) assert.equal(neverTell(clip(t)), true, t)
  assert.equal(neverTell(clip('सलमान खान पहुंचे कोर्ट', '', now, { fields: 'entertainment,bollywood' })), true)
  assert.equal(neverTell(clip('सोनीपत में मिठाई की दुकान पर फायरिंग')), false)
  assert.equal(neverTell(clip('गुरुग्राम में रेपो रेट का असर')), false)
})

test('police stories lead, deaths lose points, older loses to newer', () => {
  const s = (t, at) => haryanaScore(clip(t, '', at), now).score
  assert.ok(s('रोहतक में दो हथियार सप्लायर गिरफ्तार') > s('चरखी दादरी में घने कोहरे की चादर'))
  assert.ok(s('अंबाला में बदमाशों ने की फायरिंग') > s('अंबाला में बदमाशों ने की फायरिंग, एक की मौत'))
  assert.ok(s('करनाल में फायरिंग', now - 3_600_000) > s('करनाल में फायरिंग', now - 20 * 3_600_000))
})

test('one event is told once, by clip and by story, and old clips are left', () => {
  const a = clip('अंबाला के उगाला क्षेत्र में पेड़ से टकराई कार, चार लोग घायल', 'हरियाणा के अंबाला में उगाला के पास कार पेड़ से टकराई, चार घायल')
  const b = clip('ट्रक को बचाने में पेड़ से टकराई कार, उगाला के पास चार घायल', 'हरियाणा के अंबाला')
  assert.equal(sameStory(a.title, `${b.title} ${b.text}`), true)
  assert.equal(haryanaStories([a, b], [], now).length, 1)
  assert.equal(haryanaStories([a], ['कार पेड़ से टकराई, अंबाला के उगाला की खबर, चार घायल'], now).length, 0)
  assert.equal(haryanaStories([a], ['करनाल में ठेके के बाहर फायरिंग'], now).length, 1)
  assert.equal(haryanaStories([{ ...a, at: now - 41 * 3_600_000 }], [], now).length, 0)
  assert.equal(haryanaStories([clip('लुधियाना में फायरिंग')], [], now).length, 0)
  // The approved first package's clip gives a stable mark.
  assert.equal(storySlug('301226_ed_vo_pkg_sonipat_asi_thar_accident'), 'ians-pkg-haryana-8ea99d3d70')
})

test('pictures: cut at the shots, without the speaker, shared over the lines in order', () => {
  const shots = shotsFrom([4, 9, 9.5, 20], 30, [[12, 18]])
  assert.ok(shots.every(([a, b]) => b - a >= 1 && b - a <= 6.01 && b <= 29.6))
  assert.ok(shots.every(([a, b]) => b <= 12 || a >= 18))
  const p = sharePictures(shots, [6, 5])
  assert.equal(p.length, 2)
  assert.notDeepEqual(p[0][0], p[1][0])
  assert.deepEqual(sharePictures([[0, 2]], [5])[0], [[0, 2]])
})

test('phone numbers and number plates are caught', () => {
  assert.equal(privateText('CALL 98765 43210'), true)
  assert.equal(privateText('HR 10 AB 1234'), true)
  assert.equal(privateText('DELHI POLICE 2026'), false)
})

const plan = { hook: 'पुलिस ने रोका तो क्या हुआ?', headline: 'सोनीपत: ASI घायल', lines: ['पहली लाइन।', 'दूसरी लाइन।', 'तीसरी लाइन।'], bytes: [null, { clip: 1, start: 3, end: 9, headline: 'जनता की राय', captions: [] }, null], outro: 'आपकी क्या राय है?' }

test('the story file: a person speaks after the line that introduces them', () => {
  const f = storyFile(plan, plan.lines.map((_, i) => ({ file: `v${i}.mp3`, seconds: 4 })), [[0, 5], [6, 10]], ['a.mp4', 'b.mp4'], 'सोनीपत')
  assert.deepEqual(f.parts.map((p) => p.kind), ['vo', 'vo', 'byte', 'vo'])
  assert.equal(f.parts[2].clip, 'b.mp4')
  assert.equal(f.label, 'सोनीपत, हरियाणा')
})

test('texts: Haryana tags, the Ref line, no agency name', () => {
  const t = haryanaTexts(plan, 'सोनीपत', ['Ref: 8ea99d3d70'])
  assert.ok(t.title.length <= 100 && t.title.endsWith('#Shorts') && t.title.includes('सोनीपत'))
  assert.match(t.description, /#HaryanaNews #Sonipat/)
  assert.match(t.description, /\nRef: 8ea99d3d70$/)
  assert.doesNotMatch(`${t.title}${t.description}${t.caption}`, /IANS|AI\b/)
})
