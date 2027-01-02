import test from 'node:test'
import assert from 'node:assert/strict'
import { hasAiScene, isCrime, addRefusal, refusedNow, withoutRefused, haryanaPlace, haryanaScore, haryanaStories, haryanaTexts, isPolitics, neverTell, otherSide, peopleOn, privateText, sameStory, sharePictures, shotsFrom, storySlug, tightQuote } from './haryana.mjs'
import { plainFault, gateMeta, refusal, storyFile } from './haryana-package.mjs'
import { kindOfSlug } from '../pipeline/quality.mjs'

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

test('Haryana politics: the state and its leaders, wherever they speak, never a crime', () => {
  const said = clip('“आदिवासी विरोधी है मोदी सरकार”', 'दिल्ली: कांग्रेस सांसद रणदीप सिंह सुरजेवाला ने आदिवासी मुद्दे पर निशाना साधा। (बाइट - रणदीप सिंह सुरजेवाला, सांसद)')
  assert.equal(haryanaPlace(said), 'हरियाणा')
  assert.equal(isPolitics(said), true)
  assert.equal(isPolitics(clip('CM नायब सिंह सैनी ने किया मेले का शुभारंभ')), true)
  assert.equal(isPolitics(clip('हरियाणा के झज्जर में कांग्रेस नेता की गोली मारकर हत्या')), false)
  assert.equal(isPolitics(clip('रोहतक में बोले रणदीप हुड्डा, युवा बजा रहे डंका')), false)
  // Another state's leader who only mentions Haryana stays out.
  assert.equal(haryanaPlace(clip('‘अब यूपी में जीत की हैट्रिक लगने वाली है’', 'आगरा, उत्तर प्रदेश: अमित शाह ने कहा')), '')
})

test('the afternoon takes a political story first, the morning the best of any kind', () => {
  const crime = clip('करनाल में ठेके के बाहर फायरिंग, बदमाश फरार', 'Byte : एसपी')
  const pol = clip('हरियाणा विधानसभा में बिल पर हंगामा')
  assert.equal(haryanaStories([pol, crime], [], now)[0].title, crime.title)
  assert.equal(haryanaStories([pol, crime], [], now, 40, true)[0].title, pol.title)
  assert.equal(haryanaStories([crime], [], now, 40, true)[0].title, crime.title)
})

test('the other side: another leader on the same matter, or nobody', () => {
  const a = clip('गन्ना भाव पर दीपेंद्र हुड्डा का हमला', 'दीपेंद्र हुड्डा ने गन्ना किसानों के बकाया भुगतान पर सरकार को घेरा')
  const b = clip('कृषि मंत्री का जवाब', 'गन्ना किसानों को बकाया भुगतान जल्द, मंत्री बोले। बाइट - कृषि मंत्री')
  const c = clip('सड़क योजना पर मंत्री', 'सड़क योजना का ऐलान। बाइट - मंत्री')
  assert.equal(otherSide(a, [a, c, b], now), b)
  assert.equal(otherSide(a, [a, c], now), null)
})

test('YouTube AI declaration: only footage, text and the narrator go undeclared; anything new or unknown is declared', () => {
  const plan = { hook: 'h', headline: 'x', outro: 'o', lines: ['a', 'b'], bytes: [{ clip: 0, start: 1, end: 8, headline: 'q', captions: [], crop: [0, 0, 9, 9] }, null] }
  const story = () => storyFile(plan, plan.lines.map((_, i) => ({ file: `v${i}.mp3`, seconds: 4 })), [[0, 5], [6, 10]], ['a.mp4', 'b.mp4'], 'सोनीपत', 's.mp3')
  assert.equal(hasAiScene(story()), false)
  assert.equal(hasAiScene({ ...story(), anchor: 'anchor.mp4' }), true)
  assert.equal(hasAiScene({ ...story(), parts: [...story().parts, { kind: 'anchor', clip: 'anchor.mp4' }] }), true)
  assert.equal(hasAiScene({ ...story(), parts: [{ ...story().parts[0], ai_picture: 'p.png' }] }), true)
  assert.equal(hasAiScene({ ...story(), parts: [{ ...story().parts[1], spoken_as: 'नेता' }] }), true)
  assert.equal(hasAiScene({}), true)
  assert.equal(hasAiScene(undefined), true)
})

test('no Haryana caption or description mentions AI', () => {
  const t = haryanaTexts({ hook: 'h', lines: ['a', 'b'], outro: 'o' }, 'सोनीपत', ['Ref: 0123456789'])
  assert.doesNotMatch(`${t.title}\n${t.description}\n${t.caption}`, /\bAI\b|एआई/)
})

test('a refused package: a new title, another story, or stop', () => {
  assert.deepEqual(refusal({ repair: true, carry: 'c', reasons: [{ desk: 'story', code: 'title', what: 't', fix: 'title' }], fixes: { title: 'नया शीर्षक' } }), { reasons: ['t'], title: 'नया शीर्षक', carry: 'c' })
  assert.deepEqual(refusal({ reasons: [{ desk: 'story', code: 'title', what: 't' }, { desk: 'look', code: 'look', what: 'dark' }], fixes: { title: 'x' } }), { reasons: ['t', 'dark'] })
  assert.equal(refusal({ error: true, reasons: [{ what: 'could not run' }] }).stop, true)
  assert.equal(refusal({ stopped: true, reasons: [] }).stop, true)
})

test('the check gets every narrated line, the headlines of the voices and the agency text', () => {
  const m = gateMeta({ hook: 'हुक', lines: ['एक', 'दो'], bytes: [{ headline: 'किसान: बात' }, null] }, { title: 'T', text: 'x'.repeat(4000) }, { title: 'U', text: 'y' })
  assert.equal(m.kind, 'package')
  assert.deepEqual(m.script, [{ headline: 'किसान: बात', narration: 'एक' }, { headline: '', narration: 'दो' }])
  assert.ok(m.source.length <= 5000 && m.source.includes('U: y'))
  assert.equal(kindOfSlug(storySlug('abc')), 'package')
})

test('a quote starts and ends where the person speaks, and its captions move along', () => {
  const b = { clip: 0, start: 12, end: 22, headline: 'एसपी', captions: [{ start: 0, end: 5, text: 'एक' }, { start: 5, end: 10, text: 'दो' }] }
  const t = tightQuote(b, [[11.5, 15.5], [21.4, 30]])
  assert.deepEqual([t.start, t.end], [15.35, 21.55])
  assert.deepEqual(t.captions, [{ start: 0, end: 1.65, text: 'एक' }, { start: 1.65, end: 6.2, text: 'दो' }])
  assert.deepEqual(tightQuote(b, []), b)
  assert.deepEqual(tightQuote(b, [[16, 17]]), b) // a short breath stays
  assert.equal(tightQuote(b, [[15, 18]]), null) // a long pause in the middle
  assert.equal(tightQuote(b, [[11, 20]]), null) // hardly anything said
  assert.equal(tightQuote(b, [[11, Infinity]]), null)
})

test('public reaction: people on this very event, never another accident', () => {
  const a = clip('करनाल में बेखौफ बदमाश, शराब के ठेके के बाहर ताबड़तोड़ फायरिंग, दहशत में लोग', 'करनाल पुलिस मौके पर पहुंची, स्थानीय लोगों में दहशत')
  const crash = clip('ट्रक को बचाने के चक्कर में पेड़ से टकराई कार, परिवार के 4 लोगों की दर्दनाक मौत', 'करनाल पुलिस मौके पर पहुंची, स्थानीय लोगों ने बताया')
  const views = clip('करनाल में ठेके के बाहर फायरिंग पर स्थानीय लोगों ने जताई चिंता', 'लोग बोले')
  assert.equal(peopleOn(a, [a, crash], now), null)
  assert.equal(peopleOn(a, [a, crash, views], now), views)
})

test('a fault that can be measured is found before a check is paid for', () => {
  const ok = { duration: 50, hasAudio: true, black: [], frozen: [[3, 6]], silent: [[10, 12]] }
  assert.equal(plainFault(ok), '')
  assert.match(plainFault({ ...ok, silent: [[25, 28.5]] }), /silence from 25/)
  assert.match(plainFault({ ...ok, silent: [[46, null]] }), /silence/)
  assert.match(plainFault({ ...ok, hasAudio: false }), /silence/)
  assert.match(plainFault({ ...ok, frozen: [[3, 9]] }), /standing/)
})

test('a crime story is blurred, a political one is not; neither makes the package an AI scene', () => {
  assert.equal(isCrime(clip('करनाल में शराब के ठेके के बाहर फायरिंग', 'पुलिस की टीमें लगी हैं')), true)
  assert.equal(isCrime(clip('सोनीपत में बेखौफ थार सवार, ASI का पैर कुचला', 'पुलिस ने केस दर्ज किया')), true)
  assert.equal(isCrime(clip('मुख्यमंत्री नायब सैनी बोले: पंचायतों को 904 करोड़ रुपये मिले')), false)
  assert.equal(isCrime(clip('हरियाणा में कोहरे का कहर, स्कूल बंद')), false)
  const plan = { hook: 'h', headline: 'H', lines: ['क', 'ख'], bytes: [null, null], outro: 'o?' }
  const card = { line: 1, items: [{ label: 'पहली किस्त', value: '576 करोड़' }, { label: 'दूसरी किस्त', value: '904 करोड़' }] }
  const f = storyFile(plan, [{ file: 'a', seconds: 4 }, { file: 'b', seconds: 4 }], [[0, 20]], ['a.mp4'], 'हरियाणा', '', { blur: true, card })
  assert.equal(f.blur, true)
  assert.deepEqual([f.parts[0].card, f.parts[1].card], [undefined, card.items])
  assert.equal(hasAiScene(f), false)
  const plain = storyFile(plan, [{ file: 'a', seconds: 4 }, { file: 'b', seconds: 4 }], [[0, 20]], ['a.mp4'], 'हरियाणा')
  assert.equal('blur' in plain || plain.parts.some((p) => 'card' in p), false)
})

test('a story the quality check stopped comes after new ones, once more, and is then left alone', () => {
  const t = Date.parse('2027-01-02T09:00:00Z')
  const one = addRefusal({}, 'cm', 'said twice', t - 20 * 3_600_000)
  const two = addRefusal(one, 'cm', 'wrong words', t)
  assert.deepEqual([one.cm.n, two.cm.n, two.cm.why], [1, 2, 'wrong words'])
  const stories = [{ name: 'cm' }, { name: 'karnal' }]
  assert.deepEqual(withoutRefused(stories, {}).map((c) => c.name), ['cm', 'karnal'])
  assert.deepEqual(withoutRefused(stories, one).map((c) => c.name), ['karnal', 'cm'])
  assert.deepEqual(withoutRefused(stories, two).map((c) => c.name), ['karnal'])
  assert.deepEqual(refusedNow(one, t + 48 * 3_600_000), {})
  assert.equal(addRefusal(one, 'cm', 'x', t + 48 * 3_600_000).cm.n, 1)
})
