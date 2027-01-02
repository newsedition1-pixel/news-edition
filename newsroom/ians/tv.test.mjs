import test from 'node:test'
import assert from 'node:assert/strict'
import { anchorMode, boardTimes, buildTv, byteScene, charsFor, clipPerson, evenly, fitChapters, groupOf, introOnly, mayShow, MIN_CHARS, names, needsBlur, sameMatter, samePerson, searchWords, shownFilm, takeOf, takeShots, tallSkips, TALL_MAX_S, TIME, tvMode, tvScenes, tvStories, tvTexts, usedShots, wideSeconds, WIDE_MAX_S, withoutTaken, WORDS_MAX } from './tv.mjs'
import { clipCost, clipFault, CLIPS_A_DAY, mayMake, readWallet, todayState, voiceBudget, voiceModel } from './tv-anchor.mjs'

const now = Date.UTC(2027, 0, 2, 10)
const clip = (name, title, text = '', h = 1) => ({ name, title, text: text || `${title}। `.repeat(4), at: now - h * 3_600_000, files: [] })
const offer = clip('a', 'सपा का कांग्रेस को 44 सीटों का ऑफर तो कांग्रेस बोली, हमारी तो 403 सीटों की तैयारी', 'यूपी चुनाव से पहले कांग्रेस और सपा में गठबंधन को लेकर खींचतान बढ़ती जा रही है। दावा किया जा रहा है कि कांग्रेस ने सपा के 44 सीटों वाले प्रस्ताव को ठुकरा दिया है। गठबंधन हमेशा सम्मानजनक होना चाहिए, एकतरफा और कमजोर समझौता नहीं चलता।')
const share = clip('b', "यूपी का दंगल: सीट शेयरिंग पर सपा-कांग्रेस में बढ़ी 'लड़ाई'", 'यूपी में विधानसभा चुनाव 2027 से पहले सपा और कांग्रेस के बीच सीटों के बंटवारे को लेकर खींचतान जारी है। सपा ने कांग्रेस को 44 सीटों का ऑफर दिया है, लेकिन कांग्रेस इससे सहमत नहीं है।')
const rain = clip('c', 'लखनऊ में तेज बारिश से कई इलाकों में पानी भरा', 'लखनऊ में रातभर हुई तेज बारिश के बाद कई इलाकों में पानी भर गया। नगर निगम की टीमें पंप लगाकर पानी निकाल रही हैं। लोगों को दफ्तर और स्कूल जाने में दिक्कत हुई।')

test('clips of one matter are grouped, another story is not', () => {
  assert.equal(sameMatter(offer, share), true)
  assert.equal(sameMatter(offer, rain), false)
  assert.deepEqual(groupOf(offer, [offer, rain, share]).map((c) => c.name), ['a', 'b'])
})

test('the story with more clips comes first; a told one and a crime without the face blur stay out', () => {
  const crime = clip('d', 'लखनऊ में पुलिस ने लूट के आरोपी को गिरफ्तार किया', 'लखनऊ पुलिस ने लूट के मामले में एक आरोपी को गिरफ्तार किया है। पुलिस के मुताबिक आरोपी के पास से नकदी बरामद हुई है। उसके खिलाफ पहले से कई मामले दर्ज हैं और पूछताछ जारी है।')
  const list = tvStories([rain, offer, share, crime], { kind: 'pair', now })
  assert.deepEqual(list.map((s) => s.clips.map((c) => c.name)), [['a', 'b'], ['c']])
  assert.equal(tvStories([crime], { kind: 'pair', now, blur: true })[0].crime, true)
  assert.deepEqual(tvStories([rain, offer], { kind: 'pair', now, told: ['लखनऊ में तेज बारिश, कई इलाकों में पानी भरा #Shorts'] }).map((s) => s.clips[0].name), ['a'])
})

test('a search for more footage has at least two words', () => {
  for (const q of searchWords(offer.title)) assert.ok(q.split(' ').length >= 2)
})

const voices = [7, 9, 6, 8, 7, 7]
const chapters = [
  { say: 'खोल', line: 'पहली', tag: '', people: [], byte: null },
  { say: 'सपा ने 403 में से 44 सीटें दीं', line: 'दूसरी', tag: '', people: [], byte: null, share: { title: '403 में से 44', whole: 403, part: 44, inner: 0, labels: { whole: 'कुल', part: 'प्रस्ताव', inner: '' } } },
  { say: 'नेता', line: 'तीसरी', tag: '', people: [], byte: { clip: 1, start: 10, end: 19, name: 'नेता जी', post: 'सांसद', captions: [{ start: 0, end: 9, text: 'हमारी बात साफ़ है' }] } },
  { say: 'बीच की बात', line: 'चौथी', tag: '', people: [], byte: null },
  { say: 'गौतम ने कहा, फिर सपा ने', line: 'पाँचवीं', tag: '', people: [], byte: null, board: { title: 'कौन क्या कह रहा', points: [{ text: 'गौतम की बात' }, { text: 'सपा की बात' }] } },
  { say: 'अंत', line: 'आख़िरी', tag: '', people: [], byte: null },
]
const pool = (n, len = 4, of = 0) => Array.from({ length: n }, (_, i) => ({ clip: `c${of}.mp4`, of, start: of * 1000 + i * 10, end: of * 1000 + i * 10 + len, face: false }))

test('the length follows the footage, and a package that is too long loses a plain chapter first', () => {
  assert.deepEqual(fitChapters(chapters, voices), [0, 1, 2, 3, 4, 5])
  assert.deepEqual(fitChapters(chapters, voices, { max: 62 }), [0, 1, 2, 4, 5])
  assert.equal(fitChapters(chapters, voices, { max: 20 }), null)
  assert.ok(charsFor(0, {}) < MIN_CHARS + 60)
  assert.ok(charsFor(0, { anchor: false }) < MIN_CHARS)
  assert.ok(charsFor(70, { voices: 18 }) >= MIN_CHARS)
  assert.ok(charsFor(500, {}) <= 950)
})

test('shots are used once, add up to the scene and never flash', () => {
  const p = [...pool(5), ...pool(3, 4, 1)]
  const a = takeShots(p, 9.2, 1)
  assert.deepEqual(a.map((s) => s.clip), ['c1.mp4', 'c1.mp4', 'c1.mp4'])
  const long = a.reduce((s, x) => s + x.end - x.start, 0)
  assert.ok(long >= 9.2 && long < 9.35, `${long}`)
  assert.ok(a.every((s) => s.end - s.start >= 1.19))
  assert.equal(p.length, 5)
  assert.deepEqual(takeShots(p, 60), [])
  assert.equal(p.length, 5)
  // The last shot would be a flash of 0.3 s: the one before it gives way.
  const b = takeShots(pool(3), 8.3)
  assert.ok(b.at(-1).end - b.at(-1).start >= 1.19)
  assert.ok(Math.abs(b.reduce((s, x) => s + x.end - x.start, 0) - 8.34) < 0.03)
})

test('the upright version stays within its limit by leaving out scenes, the wide one keeps them', () => {
  const v = [9, 12, 10, 12, 12, 10]
  const skip = tallSkips(chapters, v, 6, 'new')
  assert.ok(skip.has(4))
  assert.ok(!skip.has(0) && !skip.has(5))
  const left = chapters.map((_, i) => i).filter((i) => !skip.has(i))
  assert.ok(wideSeconds(left.map((i) => chapters[i]), left.map((i) => v[i]), 6, 'new') <= TALL_MAX_S)
  assert.ok(wideSeconds(chapters, v, 6, 'new') <= WIDE_MAX_S)
})

const plan = { title: 'यूपी: सीटों का संग्राम', topic: 'यूपी चुनाव 2027', chapters, ticker: ['एक', 'दो'], outro: 'आपकी क्या राय है?' }
const build = (opening, n = 30, more = {}) => tvScenes({ plan, voices: voices.map((seconds, i) => ({ file: `v${i}.mp3`, seconds })), outro: { text: 'x', question: plan.outro, file: 'o.mp3', seconds: 4 }, opening, greeting: 'g.mp4', pool: [...pool(n), ...pool(3, 4, 1)], views: chapters.map((c) => (c.byte ? { file: 'c1.mp4', w: 1920, h: 1080, panel: null, crop: null } : null)), date: '2 जनवरी 2027', ...more })?.tv

test('the running order: title, anchor, chapters, question, anchor, end; no picture twice', () => {
  const tv = build({ kind: 'new', video: 'a.mp4' })
  assert.deepEqual(tv.scenes.map((s) => s.type), ['title', 'anchor', 'share', 'vo', 'byte', 'vo', 'board', 'vo', 'vo', 'anchor', 'end'])
  assert.equal(tv.scenes[1].video, 'a.mp4')
  const used = usedShots(tv).map((x) => x.join())
  assert.equal(new Set(used).size, used.length)
  assert.equal(tv.scenes[3].shots[0].clip, 'c1.mp4') // the chapter before a speaker shows that speaker's clip
  // With few pictures the lines without one stand in large type; no shot is used a second time.
  const few = build({ kind: 'new', video: 'a.mp4' }, 4)
  assert.ok(few.scenes.some((s) => s.type === 'words'))
  const again = usedShots(few).map((x) => x.join())
  assert.equal(new Set(again).size, again.length)
})

const one = { title: 'गठबंधन की बातचीत के सवाल पर बोले कांग्रेस सांसद इमरान मसूद', text: 'कांग्रेस सांसद इमरान मसूद ने कहा कि हर मुद्दे पर चर्चा होगी।' }
const many = { title: 'सपा का कांग्रेस को 44 सीटों का ऑफर', text: 'Byte : राजेंद्र पाल गौतम, प्रभारी\nByte : आरपी सिंह, प्रवक्ता, बीजेपी' }

test('whose face a clip shows is only said when its own text names one person', () => {
  assert.equal(clipPerson(one, ['इमरान मसूद'], true), 'इमरान मसूद')
  assert.equal(clipPerson(one, ['इमरान मसूद'], false), null) // the list was not confirmed
  assert.equal(clipPerson(one, ['राहुल गांधी'], true), null) // a name the clip does not have
  assert.equal(clipPerson(many, ['राजेंद्र पाल गौतम', 'आरपी सिंह'], true), null)
  assert.equal(clipPerson(many, ['आरपी सिंह'], true), null) // two speakers listed, whatever the list says
  assert.equal(clipPerson(rain, [], true), '')
  const pal = { title: 'गठबंधन पर जगदंबिका पाल का हमला', text: 'सांसद जगदंबिका पाल ने योगी आदित्यनाथ का भी ज़िक्र किया। (बाइट - जगदंबिका पाल, बीजेपी सांसद)' }
  assert.equal(clipPerson(pal, ['जगदंबिका पाल', 'योगी आदित्यनाथ'], true), 'जगदंबिका पाल')
  assert.equal(clipPerson({ ...pal, title: 'गठबंधन पर हमला' }, ['जगदंबिका पाल', 'योगी आदित्यनाथ'], true), null)
  assert.equal(clipPerson({ ...pal, text: pal.text.replace(/\(.*/, '') }, ['जगदंबिका पाल', 'योगी आदित्यनाथ'], true), null)
})

test('a name is not taken for another that shares its surname', () => {
  assert.equal(names('राहुल गांधी ने कहा', 'प्रियंका गांधी'), false)
  assert.equal(names('सीएम योगी ने कहा', 'योगी आदित्यनाथ'), true)
  assert.equal(names('अखिलेश यादव ने कहा', 'शिवपाल यादव'), false)
})

test('a line about one leader never stands over the face of another', () => {
  const face = { face: true }
  const about = (say, people) => ({ say, line: '', people })
  const masood = 'इमरान मसूद'
  assert.equal(mayShow(face, masood, about('इमरान मसूद ने प्रस्ताव पर नाराज़गी जताई।', [masood]), true), true)
  assert.equal(mayShow(face, masood, about('एनडीए के नेता गठबंधन पर हमलावर हैं।', []), true), false)
  assert.equal(mayShow(face, masood, about('राहुल गांधी ने कहा कि बात जारी है।', ['राहुल गांधी']), true), false)
  assert.equal(mayShow(face, masood, about('इमरान मसूद ने राहुल गांधी का बचाव किया।', [masood, 'राहुल गांधी']), true), false)
  assert.equal(mayShow(face, null, about('इमरान मसूद ने कहा।', [masood]), true), false) // the clip has several people
  assert.equal(mayShow(face, masood, about('इमरान मसूद ने कहा।', null), true), false) // the chapter's people are not sure
  // Nobody can be recognised: fine anywhere. Not known whether somebody can: as if somebody could.
  assert.equal(mayShow({ face: false }, null, about('एनडीए का दावा', []), true), true)
  assert.equal(mayShow({}, null, about('एनडीए का दावा', []), true), false)
  // People in the rain are nobody's rival; the same faces in a political story are left out.
  assert.equal(mayShow(face, '', about('कई इलाकों में पानी भर गया।', []), false), true)
  assert.equal(mayShow(face, '', about('कई इलाकों में पानी भर गया।', []), true), false)
})

const script = (n) => ({ title: 'सीटों का संग्राम', topic: 'यूपी', outro: 'क्या बात बनेगी?', ticker: ['एक', 'दो'], chapters: [
  { say: 'बातचीत सीटों पर अटक गई है।', line: 'अटकी बात', tag: '', people: [], byte: null },
  { say: 'इमरान मसूद ने कांग्रेस की बात रखी।', line: 'मसूद की बात', tag: '', people: ['इमरान मसूद'], byte: { clip: 1, start: 1010, end: 1022, name: 'इमरान मसूद', post: 'सांसद', captions: [] } },
  ...Array.from({ length: n }, () => ({ say: 'एनडीए के नेता गठबंधन पर हमलावर हैं।', line: 'एनडीए का दावा', tag: '', people: [], byte: null })),
  { say: 'फ़ैसला बाकी है।', line: 'आगे क्या', tag: '', people: [], byte: null },
] })
const faces = (list) => list.map((s) => ({ ...s, face: true }))
const made = (n, extra = []) => { const plan = script(n); return buildTv({ plan, voices: plan.chapters.map((_, i) => ({ file: `v${i}`, seconds: 5 })), outro: { text: 'x', question: plan.outro, file: 'o', seconds: 3 }, opening: { kind: 'new', video: 'a.mp4' }, greeting: 'g.mp4', pool: [...faces(pool(12)), ...faces(pool(4, 4, 1)), ...extra], who: [null, 'इमरान मसूद'], politics: true, views: plan.chapters.map((c) => (c.byte ? { file: 'c1.mp4', w: 1920, h: 1080, panel: null, crop: null } : null)), date: 'x' }) }

test('a whole package: each face only under its own name, the other lines in large type or over shots without faces', () => {
  const { tv } = made(1)
  for (const s of tv.scenes.filter((x) => x.shots)) {
    assert.ok(s.shots.every((x) => x.clip === 'c1.mp4'), s.type)
    assert.match(s.text, /इमरान मसूद/)
  }
  assert.ok(tv.scenes.filter((s) => /एनडीए/.test(s.text ?? '')).every((s) => s.type === 'words' && !s.shots))
  // Shots without faces take the place of the letters.
  const neutral = made(1, pool(8, 4, 2)).tv
  assert.ok(neutral.scenes.filter((s) => /एनडीए/.test(s.text ?? '')).every((s) => s.type === 'vo' && s.shots.every((x) => x.clip === 'c2.mp4')))
})

test('too many lines without a sure picture: some go, and when that is not enough there is no TV package', () => {
  const r = made(3)
  assert.ok(r.words.length <= WORDS_MAX && r.keep.length < 6)
  const plan = { ...script(1), chapters: script(3).chapters.filter((c) => !c.byte) }
  const none = buildTv({ plan, voices: plan.chapters.map(() => ({ file: 'v', seconds: 9 })), outro: { text: 'x', question: 'क्या?', file: 'o', seconds: 3 }, opening: { kind: 'off' }, greeting: 'g', pool: faces(pool(20)), who: [null], politics: true, views: plan.chapters.map(() => null), date: 'x' })
  assert.match(none.why, /too few pictures/)
})

test('without a new clip the ready greeting opens and the narrator tells the headline; without an anchor only the narrator', () => {
  const fixed = build({ kind: 'fixed' })
  assert.deepEqual(fixed.scenes.slice(0, 3).map((s) => s.type), ['title', 'anchor', 'vo'])
  assert.equal(fixed.scenes[1].video, 'g.mp4')
  assert.ok(!build({ kind: 'off' }).scenes.some((s) => s.type === 'anchor'))
})

test('a speaker in a window or an upright clip is shown in a window, never between bars', () => {
  const b = chapters[2].byte
  assert.equal(byteScene(b, 'f', { w: 1920, h: 1080, panel: [0.02, 0.09, 0.45, 0.76], crop: null })[0].type, 'quote')
  assert.deepEqual(byteScene(b, 'f', { w: 1080, h: 1920, panel: null, crop: null }).map((s) => [s.type, !!s.wide_only, !!s.tall_only]), [['quote', true, false], ['byte', false, true]])
  assert.equal(byteScene(b, 'f', { w: 1920, h: 1080, panel: null, crop: [0.3, 0.1, 0.5, 0.7] })[0].zoom, 1.36)
})

test('board points come in order, the first at once', () => {
  const t = boardTimes([{ text: 'गौतम की बात' }, { text: 'सपा की बात' }], 'गौतम ने कहा, फिर सपा ने', 8).map((p) => p.at)
  assert.equal(t[0], 0)
  assert.ok(t[1] >= 0.6 && t[1] <= 7.2)
})

test('a line that only introduces a speaker is known', () => {
  assert.equal(introOnly('कांग्रेस सांसद इमरान मसूद ने ये कहा।'), true)
  assert.equal(introOnly('कांग्रेस ने 44 सीटों का प्रस्ताव ठुकरा दिया है।'), false)
})

test('the texts carry the marks and no agency name', () => {
  const t = tvTexts(plan, { kind: 'roundup', refs: ['Ref: 1', 'Ref: 2'], pkgLine: 'Pkg: x' })
  assert.ok(t.title.length <= 100 && t.title.endsWith('#Shorts'))
  assert.ok(t.description.includes('Pkg: x\nRef: 1\nRef: 2'))
  assert.ok(!/IANS|\bAI\b/.test(JSON.stringify(t)))
})

test('switches', () => {
  assert.equal(anchorMode({}), 'all')
  assert.equal(anchorMode({ IANS_TV_ANCHOR: 'Two' }), 'two')
  assert.equal(anchorMode({ IANS_TV_ANCHOR: 'x' }), 'all')
  assert.deepEqual([tvMode({}), tvMode({ IANS_TV: 'off' }), tvMode({ IANS_TV: 'check' })], ['on', 'off', 'check'])
})

const state = (s = {}) => ({ day: 'd', clips: 0, voice: 0, ...s })
const purse = (balance = 14.64, prepaid = true) => ({ balance, prepaid })
const ask = (x) => mayMake({ mode: 'all', kind: 'pair', hour: 11, state: state(), wallet: purse(), seconds: 8, ...x })

test('a new anchor clip: five a day, never a second try, never below the reserve, never on a wallet that tops itself up', () => {
  assert.deepEqual(ask({}), { ok: true, cost: 0.4 })
  assert.equal(ask({ state: state({ clips: CLIPS_A_DAY }) }).ok, false)
  assert.equal(ask({ wallet: purse(2.3) }).ok, false)
  assert.equal(ask({ wallet: purse(2.41) }).ok, true)
  assert.equal(ask({ wallet: purse(50, false) }).ok, false)
  assert.equal(ask({ wallet: null }).ok, false)
  assert.equal(ask({ seconds: 14 }).ok, false)
  assert.equal(ask({ measurable: false }).ok, false)
  for (const mode of ['off', 'fixed']) assert.equal(ask({ mode }).ok, false)
  assert.equal(ask({ mode: 'two' }).ok, false)
  assert.equal(ask({ mode: 'two', hour: 17 }).ok, true)
  assert.equal(ask({ mode: 'two', kind: 'haryana', hour: 14 }).ok, false)
  assert.equal(clipCost(8.08), 0.45)
})

test('the wallet is read only when it is one in dollars; the day starts afresh at midnight IST', () => {
  const w = (x = {}) => ({ data: { billing_type: 'wallet', wallet: { currency: 'usd', remaining_balance: 14.64, auto_reload: { enabled: false }, ...x } } })
  assert.deepEqual(readWallet(w()), { balance: 14.64, prepaid: true })
  assert.equal(readWallet(w({ auto_reload: { enabled: true } })).prepaid, false)
  assert.equal(readWallet(w({ auto_reload: undefined })).prepaid, false)
  assert.equal(readWallet(w({ remaining_balance: null })), null)
  assert.equal(readWallet({ data: { billing_type: 'subscription' } }), null)
  const saved = { day: '2027-01-02', clips: 4, voice: 900 }
  assert.equal(todayState(saved, now).clips, 4)
  assert.equal(todayState(saved, Date.UTC(2027, 0, 2, 19)).clips, 0)
})

test('the narrator reads at full price only while the day\'s later packages still fit', () => {
  const budget = voiceBudget(now)
  let used = 0
  const models = [4, 3, 2, 1, 0].map((left) => { const m = voiceModel({ chars: 1050, used, left, budget }); used += 1050 * (m === 'eleven_v4' ? 0.44 : 0.23); return m })
  assert.equal(models[0], 'eleven_v4')
  assert.ok(models.includes('eleven_v4_turbo'))
  assert.ok(used <= budget, `${used}`)
  assert.equal(voiceBudget(now, '500'), 500)
  assert.ok(voiceBudget(Date.UTC(2027, 0, 21)) > budget)
})

test('a clip of the wrong length, size or with a standing picture is not used', () => {
  const m = { width: 1920, height: 1080, duration: 8.1, hasAudio: true, frozen: [] }
  assert.equal(clipFault(m, 8), '')
  assert.ok(clipFault({ ...m, duration: 5 }, 8))
  assert.ok(clipFault({ ...m, width: 1080, height: 1920 }, 8))
  assert.ok(clipFault({ ...m, frozen: [[3, 6]] }, 8))
})

test('faces are blurred in crime stories, not because a war report says "हमला"', () => {
  const iran = { title: '"व्हाइट हाउस और पेंटागन पर हमले करेगा ईरान"', text: 'अमेरिका और इजरायल ने ईरान के खिलाफ नए सिरे से सैन्य हमले शुरू किए हैं। ईरान पर हमला हुआ तो जवाब मिलेगा।' }
  assert.equal(needsBlur(iran), false)
  assert.equal(needsBlur({ title: 'करनाल में फायरिंग', text: 'पुलिस ने दो आरोपियों को गिरफ्तार किया।' }), true)
  assert.equal(needsBlur({ title: 'बाजार में युवक पर हमला', text: 'दुकान के बाहर युवक पर हमला हुआ।' }), true)
  assert.equal(needsBlur({ ...iran, text: `${iran.text} पुलिस ने एक आरोपी को पकड़ा।` }), true)
})

test('a speaker\'s own words are cut out of the shots without reading the clip again', () => {
  const pool = [{ clip: 'a', of: 0, start: 2, end: 8, face: true }, { clip: 'a', of: 0, start: 8.2, end: 12, face: false }, { clip: 'b', of: 1, start: 1, end: 5, face: false }]
  assert.deepEqual(withoutTaken(pool, [[[4, 9]], [[0, Infinity]]]), [{ clip: 'a', of: 0, start: 2, end: 3.9, face: true }, { clip: 'a', of: 0, start: 9.1, end: 12, face: false }])
  assert.deepEqual(withoutTaken(pool, []), pool)
  assert.deepEqual(evenly([1, 2, 3, 4, 5, 6], 3), [1, 3, 5])
  assert.deepEqual(evenly([1, 2], 3), [1, 2])
})

test('only film that is shown sharp is blurred, each piece once, and the plan then shows the blurred piece', () => {
  const shot = { clip: 'a', start: 2, end: 6 }
  const tv = { scenes: [{ type: 'title', soft: [{ clip: 'a', start: 0, end: 3 }] }, { type: 'vo', shots: [{ ...shot }, { clip: 'anchor', start: 0, end: 2 }] }, { type: 'vo', shots: [{ ...shot }] },
    { type: 'quote', clip: 'a', start: 10, end: 15, wide_only: true }, { type: 'byte', clip: 'a', start: 10, end: 15, tall_only: true }, { type: 'anchor', video: 'a' }] }
  const { list, put } = shownFilm(tv, ['a'])
  assert.deepEqual(list.map((x) => [x.start, x.end, x.speaker]), [[2, 6, false], [10, 15, true]])
  put(0, 's0'); put(1, 's1')
  assert.deepEqual(tv.scenes[1].shots[0], { clip: 's0', start: 0, end: 4 })
  assert.deepEqual(tv.scenes[2].shots[0], { clip: 's0', start: 0, end: 4 })
  assert.deepEqual([tv.scenes[3].clip, tv.scenes[4].clip, tv.scenes[4].end], ['s1', 's1', 5])
  assert.equal(tv.scenes[0].soft[0].clip, 'a')
})

test('the older format keeps at least 15 of the run\'s 45 minutes', () => {
  assert.ok(TIME.second < TIME.pay && TIME.pay < TIME.draw && TIME.draw < TIME.send && TIME.send <= 30)
})

test('two people who share a name are two people', () => {
  assert.equal(samePerson('यासूब अब्बास', 'सैफ अब्बास नकवी'), false)
  assert.equal(samePerson('मौलाना यासूब अब्बास', 'यासूब अब्बास'), true)
  assert.equal(samePerson('योगी', 'योगी आदित्यनाथ'), true)
  assert.equal(samePerson('यादव', 'अखिलेश यादव'), false)
  assert.equal(samePerson('राहुल गांधी', 'प्रियंका गांधी'), false)
  const shot = { face: true }
  const say = { say: 'यासूब अब्बास ने हमले पर बात की।', line: 'क्या बोले यासूब अब्बास' }
  assert.equal(mayShow(shot, 'सैफ अब्बास नकवी', { ...say, people: ['यासूब अब्बास'] }, false), false)
  assert.equal(mayShow(shot, 'यासूब अब्बास', { ...say, people: ['यासूब अब्बास'] }, false), true)
  assert.equal(mayShow(shot, 'यासूब अब्बास', { ...say, people: [] }, false), false)
})

test('an upright film keeps the whole head in the window beside the words', () => {
  const [wide] = byteScene({ start: 1, end: 6, name: 'क', post: '', captions: [] }, 'a', { w: 1080, h: 1920, panel: null, crop: null })
  assert.deepEqual([wide.type, wide.zoom, wide.focus], ['quote', 1, [0.5, 0.34]])
  assert.deepEqual(byteScene({ start: 1, end: 6, name: 'क', captions: [] }, 'a', { w: 1080, h: 1920, panel: null, crop: [0.1, 0.04, 0.8, 0.5] })[0].focus, [0.5, 0.29])
  const [small] = byteScene({ start: 1, end: 6, name: 'क', captions: [] }, 'a', { w: 1920, h: 1080, panel: [0.4, 0.2, 0.2, 0.5], crop: null })
  assert.equal(small.zoom, 2.2)
})

test('a line that leads to somebody\'s own words may show them in the same uncut shot, nobody else and nowhere else', () => {
  const byte = { clip: 0, start: 16, end: 24, name: 'यासूब अब्बास', take: 0 }
  const c = { say: 'यासूब अब्बास ने बात की।', line: 'क्या बोले यासूब अब्बास', people: ['यासूब अब्बास'], byte }
  const shot = { of: 0, start: 6, end: 11, face: true, take: 0 }
  assert.equal(mayShow(shot, null, c, true), true)
  assert.equal(mayShow({ ...shot, take: 1 }, null, c, true), false)
  assert.equal(mayShow({ ...shot, take: null }, null, { ...c, byte: { ...byte, take: null } }, true), false)
  assert.equal(mayShow({ ...shot, of: 1 }, null, c, true), false)
  assert.equal(mayShow({ ...shot, start: 50, end: 55 }, null, c, true), false)
  assert.equal(mayShow(shot, null, { ...c, people: ['यासूब अब्बास', 'डोनाल्ड ट्रंप'] }, true), false)
  assert.equal(mayShow(shot, null, { ...c, people: null }, true), false)
  assert.deepEqual([takeOf([5, 12], 4), takeOf([5, 12], 5), takeOf([5, 12], 30), takeOf(undefined, 3)], [0, 1, 2, null])
})
