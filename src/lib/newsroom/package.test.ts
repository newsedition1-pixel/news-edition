import { test } from 'node:test'
import assert from 'node:assert/strict'
import { buildVerifyPrompt, checkPackage, govSourcePages, hindiNumber, hindiSpoken, packageWords, parsePackage, parseVerify } from './package'

test('numbers are read aloud in Hindi words', () => {
  assert.equal(hindiNumber(25), 'पच्चीस')
  assert.equal(hindiNumber(99), 'निन्यानवे')
  assert.equal(hindiNumber(100), 'सौ')
  assert.equal(hindiNumber(500), 'पांच सौ')
  assert.equal(hindiNumber(1986), 'उन्नीस सौ छियासी')
  assert.equal(hindiNumber(2017), 'दो हज़ार सत्रह')
  assert.equal(hindiNumber(75000), 'पचहत्तर हज़ार')
  assert.equal(hindiNumber(1025000), 'दस लाख पच्चीस हज़ार')
  assert.equal(hindiNumber(30000000), 'तीन करोड़')
  assert.equal(hindiSpoken('भत्ता ₹25 से ₹500 हुआ'), 'भत्ता पच्चीस रुपये से पांच सौ रुपये हुआ')
  assert.equal(hindiSpoken('10 लाख+ नौकरियां, 75,000 पत्र'), 'दस लाख से ज़्यादा नौकरियां, पचहत्तर हज़ार पत्र')
  assert.equal(hindiSpoken('12% बढ़ा'), 'बारह प्रतिशत बढ़ा')
  assert.equal(hindiSpoken('₹2 करोड़'), 'दो करोड़ रुपये')
  assert.equal(hindiSpoken('10.25 लाख'), 'दस दशमलव दो पांच लाख')
})

const story = {
  text: 'Uttar Pradesh Chief Minister Yogi Adityanath on Thursday raised the allowance of revenue inspectors from ₹25 to ₹500 a month, unchanged since 1986. The lekhpal special allowance goes from ₹100 to ₹200. He said more than 10 lakh youth got government jobs and 75,000 appointment letters were given in 4 months. He alleged that before 2017 a "Saifai syndicate" stalled progress.',
}

const good = {
  title: 'भत्ता ₹25 से ₹500, योगी ने किस पर साधा निशाना?',
  summary: 'यूपी में राजस्व निरीक्षकों का भत्ता बढ़ा।',
  hashtags: ['UP', '#Yogi'],
  region: 'Uttar Pradesh',
  ticker: ['भत्ता ₹25 से ₹500'],
  people: [{ key: 'p1', name: 'योगी आदित्यनाथ', name_en: 'Yogi Adityanath', role: 'मुख्यमंत्री' }],
  scenes: [
    { type: 'hook', vo: '₹25 से सीधे ₹500! यूपी में राजस्व निरीक्षकों का भत्ता बढ़ गया है।', from: '₹25', to: '₹500', strap: ['लखनऊ से', 'भत्ता बढ़ा'], photo: 'p1' },
    { type: 'teaser', vo: 'मुख्यमंत्री योगी आदित्यनाथ ने लखनऊ में ये ऐलान किया। और आखिर में जानिए, उन्होंने किस पर निशाना साधा।', title: 'लखनऊ में योगी का ऐलान', teaser: 'आखिर में: किस पर निशाना?', photo: 'p1' },
    { type: 'bars', vo: 'ये भत्ता 1986 से नहीं बदला था। अब इसे सीधे बढ़ाकर पांच सौ रुपये महीना कर दिया गया है।', title: 'भत्ता (₹ प्रति माह)', items: [{ label: '1986 से', value: 25, show: '₹25' }, { label: 'अब', value: 500, show: '₹500', hi: true }] },
    { type: 'points', vo: 'लेखपालों का विशेष भत्ता ₹100 से ₹200 किया गया है।', title: 'बाकी भत्ते', points: ['लेखपाल भत्ता: ₹100 से ₹200', 'राजस्व निरीक्षक: ₹25 से ₹500'] },
    { type: 'number', vo: 'योगी का दावा है कि 10 लाख से ज़्यादा युवाओं को सरकारी नौकरी मिली, और 4 महीनों में 75,000 नियुक्ति पत्र दिए गए।', value: '10 लाख+', label: 'सरकारी नौकरियां' },
    { type: 'quote', vo: 'और निशाना? योगी ने आरोप लगाया कि 2017 से पहले सैफई सिंडिकेट तरक्की रोक रहा था। ये मुख्यमंत्री के अपने आरोप हैं।', photo: 'p1', quote: "2017 से पहले 'सैफई सिंडिकेट'|तरक्की रोक रहा था", exact: true },
    { type: 'poll', vo: 'भत्ता बढ़ना, क्या ये सही फैसला है? अपनी राय कमेंट में लिखिए, और सब्सक्राइब कीजिए।', question: 'भत्ता बढ़ना|सही फैसला है?' },
  ],
}

test('a good package parses and passes the checks; a paraphrased quote is shown as a claim', () => {
  const p = parsePackage(good)
  assert.ok(p)
  assert.equal(p.hashtags[0], '#UP')
  assert.equal(p.scenes[0].say.startsWith('पच्चीस रुपये से सीधे पांच सौ रुपये'), true)
  assert.deepEqual(checkPackage(p, story), [])
  assert.equal(p.scenes[5].exact, false)
  const w = packageWords(p, 'https://newsedition.in/article/x', ['Photo: x, CC BY 4.0'])
  assert.ok(w.youtube.title.endsWith('#Shorts'))
  assert.ok(w.youtube.description.includes('https://newsedition.in/article/x'))
  assert.ok(w.youtube.description.includes('CC BY 4.0'))
  assert.ok(!w.caption.includes('CC BY'))
})

test('the checks catch invented numbers, outlet names, unsafe words and a bad order', () => {
  const p = parsePackage({ ...good, scenes: [good.scenes[1], ...good.scenes.slice(2)] })!
  const issues = checkPackage(p, story)
  assert.ok(issues.some((i) => i.includes('first scene')))
  const q = parsePackage({ ...good, ticker: ['पीटीआई के मुताबिक 20 गुना बढ़ा'] })!
  const qi = checkPackage(q, story).join(' ')
  assert.match(qi, /outlet/)
  assert.match(qi, /20/)
  const r = parsePackage({ ...good, summary: 'मंदिर के पास ऐलान' })!
  assert.match(checkPackage(r, story).join(' '), /religion/)
  // A name that merely contains a word stays fine.
  const n = parsePackage({ ...good, summary: 'धर्मेंद्र प्रधान ने कहा' })!
  assert.doesNotMatch(checkPackage(n, story).join(' '), /religion/)
})

test('the fact checker findings become retry notes for the right lines', () => {
  const p = parsePackage(good)!
  const msgs = buildVerifyPrompt(p, story.text)
  assert.match(msgs[1].content, /1\. /)
  const issues = parseVerify({ unsupported: [{ line: 1, why: 'wrong year' }, { line: 999, why: 'x' }] }, p)
  assert.equal(issues.length, 1)
  assert.match(issues[0], /wrong year/)
  assert.deepEqual(parseVerify({ unsupported: [] }, p), [])
})

test('only the story own PIB and PMO source pages may give a photo', () => {
  const content = '<p>x</p><div class="article-sources"><ul><li><a href="https://pib.gov.in/PressReleasePage.aspx?PRID=1&amp;reg=3">PIB</a></li><li><a href="https://www.pmindia.gov.in/en/news_updates/x/">PMO</a></li><li><a href="https://x.com/PIB_India/status/1">X</a></li><li><a href="https://niti.gov.in/a">NITI</a></li><li><a href="http://pib.gov.in/old">old</a></li></ul></div>'
  assert.deepEqual(govSourcePages(content), ['https://pib.gov.in/PressReleasePage.aspx?PRID=1&reg=3', 'https://www.pmindia.gov.in/en/news_updates/x/'])
})

test('places, clips and a change of post: kept when valid, dropped or refused when not', () => {
  const raw = {
    ...good,
    people: [...good.people, { key: 'p2', name: 'केशव मौर्य', name_en: 'Keshav Maurya', role: 'उपमुख्यमंत्री' }],
    places: [{ key: 'b1', name: 'विधान भवन, लखनऊ', name_en: 'Vidhan Bhavan Lucknow' }, { key: 'b2', name: 'बिना अंग्रेज़ी नाम', name_en: '' }],
    scenes: good.scenes.map((s, i) => (i === 0 ? { ...s, bg: 'b1' } : i === 1 ? { ...s, bg: 'b9', clip: 'flag' } : i === 2 ? { ...s, clip: 'crowd' } : s)),
  }
  const p = parsePackage(raw)
  assert.ok(p)
  assert.deepEqual(p.places.map((x) => x.key), ['b1'])
  assert.equal(p.scenes[0].bg, 'b1')
  assert.equal(p.scenes[1].bg, undefined)
  assert.equal(p.scenes[1].clip, 'flag')
  assert.equal(p.scenes[2].clip, undefined)
  assert.deepEqual(checkPackage(p, story), [])
  const change = { type: 'change', vo: 'अब नई ज़िम्मेदारी।', title: 'बदलाव', out: 'p1', out_label: 'पहले', in: 'p2', in_label: 'अब' }
  const ok = parsePackage({ ...raw, scenes: [...raw.scenes.slice(0, 3), change, ...raw.scenes.slice(3)] })
  assert.ok(ok)
  assert.equal(checkPackage(ok, story).some((x) => x.includes('change scene')), false)
  const bad = parsePackage({ ...raw, scenes: [...raw.scenes.slice(0, 3), { ...change, in: 'p1' }, ...raw.scenes.slice(3)] })
  assert.ok(bad)
  assert.equal(checkPackage(bad, story).some((x) => x.includes('change scene')), true)
})

test('a voice that is too long is told how much to cut and where', () => {
  const p = parsePackage({
    title: 'परीक्षण', scenes: ['hook', 'points', 'number', 'headline', 'poll'].map((type, i) => ({ type, vo: 'क'.repeat(i === 1 ? 200 : 150), strap: ['क', 'ख'] })),
  })!
  const chars = p.scenes.reduce((n, s) => n + s.say.length, 0)
  const long = checkPackage(p, { text: 'परीक्षण' }).find((x) => x.startsWith('the voice is too long')) ?? ''
  assert.ok(chars > 690)
  assert.ok(long.includes(`cut at least ${chars - 620} characters`), long)
  assert.match(long, /longest vo first \(points 20\d/)
})
