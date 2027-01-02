import assert from 'node:assert/strict'
import test from 'node:test'
import { fullPost, alike, applyTvFacts, checkTv, introOnly, readTvSource, respell, tvFactPrompt, tvLines, tvPrompt, type TvSource } from './tvPlan'

const src = readTvSource({
  clips: [
    { title: 'सपा का कांग्रेस को 44 सीटों का ऑफर तो कांग्रेस बोली, हमारी तो 403 सीटों की तैयारी', text: 'यूपी चुनाव 2027 से पहले कांग्रेस और सपा में खींचतान बढ़ती जा रही है। दावा किया जा रहा है कि कांग्रेस ने 44 सीटों वाले प्रस्ताव को ठुकरा दिया है। एनडीए का दावा है कि गठबंधन चलेगा नहीं।' },
    { title: 'गठबंधन पर बोले इमरान मसूद', text: 'कांग्रेस सांसद इमरान मसूद ने गठबंधन पर बात की।' },
  ],
  segments: [
    { clip: 0, start: 1, end: 9, text: 'खबर एजेंसी का विवरण' },
    { clip: 1, start: 6.8, end: 10.6, text: 'कांग्रेस बड़ी कंभीरता के साथ गडबंदन पर विचार कर रही है' },
    { clip: 1, start: 10.6, end: 14, text: 'हमने बड़ी गंभीरता के साथ कोशिश की है' },
  ],
  maxChars: 700, place: '', politics: true, note: '',
}) as TvSource

const say2 = 'दावा किया जा रहा है कि कांग्रेस ने सपा का 44 सीटों वाला प्रस्ताव ठुकरा दिया है। कांग्रेस का कहना है कि उसकी तैयारी 403 सीटों की है।'
const script = (x: Record<string, unknown> = {}, ch: Record<number, Record<string, unknown>> = {}) => ({
  title: 'यूपी: सीटों का संग्राम', topic: 'यूपी चुनाव 2027', clips: [0, 1], clip_people: [[], ['इमरान मसूद']],
  chapters: [
    { say: 'यूपी चुनाव से पहले, सपा और कांग्रेस की बातचीत सीटों पर अटक गई है।', tag: 'बड़ी ख़बर', line: 'सीटों पर अटकी बात', byte: null },
    { say: say2, tag: 'उत्तर प्रदेश', line: '44 सीटें, तैयारी 403 की', byte: null },
    { say: 'गठबंधन के सवाल पर कांग्रेस सांसद इमरान मसूद ने ये कहा।', tag: 'कांग्रेस', line: 'क्या बोले इमरान मसूद', byte: { from: 1, to: 2, name: 'इमरान मसूद', post: 'सांसद, कांग्रेस', role: 'official', words: ['कांग्रेस बड़ी गंभीरता के साथ गठबंधन पर विचार कर रही है', 'हमने बड़ी गंभीरता के साथ कोशिश की है'] } },
    { say: 'फ़िलहाल दोनों दलों में सीटों पर बात नहीं बनी है।', tag: 'आगे क्या', line: 'सहमति अभी नहीं', byte: null },
  ].map((c, i) => ({ people: i === 2 ? ['इमरान मसूद'] : [], ...c, ...(ch[i] ?? {}) })),
  share: { chapter: 2, title: '403 में से 44 का प्रस्ताव', whole: 403, part: 44, inner: 0, labels: { whole: 'यूपी में कुल सीटें', part: 'सपा का प्रस्ताव', inner: '' } },
  board: { chapter: 4, title: 'अब तक क्या हुआ', points: [{ text: 'सपा का प्रस्ताव: 44 सीटें' }, { text: 'कांग्रेस: 403 की तैयारी' }] },
  ticker: ['कांग्रेस बोली, 403 सीटों की तैयारी', 'सपा का 44 सीटों का ऑफर'], outro: 'क्या गठबंधन हो पाएगा?', ...x,
})

test('a good script passes, with the speaker, the squares and the board where they belong', () => {
  const { plan, issues } = checkTv(script(), src, true)
  assert.deepEqual(issues, [])
  assert.equal(plan?.chapters[1].share?.part, 44)
  assert.equal(plan?.chapters[2].byte?.name, 'इमरान मसूद')
  assert.equal(plan?.chapters[3].board?.points.length, 2)
  assert.deepEqual(plan?.clips, [0, 1])
})

test('the speaker\'s words are shown in right spelling, and only when they are the same words', () => {
  assert.match(checkTv(script(), src).plan?.chapters[2].byte?.captions[0].text ?? '', /गंभीरता के साथ गठबंधन/)
  const heard = src.segments[1].text
  assert.equal(respell(heard, 'कांग्रेस ने गठबंधन तोड़ दिया है और अब अकेले लड़ेगी सब सीटें'), heard)
  assert.equal(respell('44 का कोई मतलब नी है', '40 का कोई मतलब नहीं है'), '44 का कोई मतलब नी है')
  assert.equal(respell(heard, undefined), heard)
  assert.ok(alike('गडबंदन', 'गठबंधन') < 1)
})

test('numbers from nowhere, a greeting, an agency name and too many words stop the script', () => {
  assert.match(checkTv(script({}, { 1: { say: say2.replace('44', '55') } }), src).issues.join(), /55/)
  assert.ok(checkTv(script({}, { 0: { say: 'नमस्कार, यूपी चुनाव से पहले सपा और कांग्रेस की बातचीत सीटों पर अटक गई है।' } }), src).issues.length)
  assert.ok(checkTv(script({ ticker: ['IANS की ख़बर', 'सपा का ऑफर'] }), src).issues.length)
  assert.match(checkTv(script(), { ...src, maxChars: 200 }).issues.join(), /at most 200/)
})

test('a chapter that only introduces a speaker goes when the speaker cannot be shown', () => {
  const five = script({}, { 2: { byte: { from: 1, to: 9, name: 'इमरान मसूद' } } })
  assert.match(checkTv(five, src, true).issues.join(), /only introduces a speaker/)
  const more = { ...five, chapters: [...five.chapters.slice(0, 3), { say: 'एनडीए का दावा है कि गठबंधन चलेगा नहीं।', tag: 'एनडीए', line: 'एनडीए का दावा', byte: null }, five.chapters[3]], board: null }
  const { plan } = checkTv(more, src)
  assert.deepEqual(plan?.chapters.map((c) => c.line), ['सीटों पर अटकी बात', '44 सीटें, तैयारी 403 की', 'एनडीए का दावा', 'सहमति अभी नहीं'])
  assert.equal(introOnly('सुनिए।'), true)
})

test('squares only for counts the source has and the chapter says', () => {
  const bad = script({ share: { chapter: 2, title: '403 में से 44', whole: 403, part: 44, inner: 40, labels: { whole: 'कुल', part: 'प्रस्ताव', inner: 'भीतर' } } })
  assert.equal(checkTv(bad, src).plan?.chapters[1].share, undefined)
})

test('the second check: a wrong headline stops it, a wrong board or voice is only left out', () => {
  const plan = checkTv(script(), src).plan!
  const lines = tvLines(plan)
  const all = lines.map(() => true)
  assert.ok(applyTvFacts(plan, { lines: all, bytes: [true] }).plan)
  assert.equal(applyTvFacts(plan, { lines: [false, ...all.slice(1)], bytes: [true] }).plan, null)
  assert.equal(applyTvFacts(plan, null).plan, null)
  const noBoard = applyTvFacts(plan, { lines: lines.map((l) => l.of !== 'board'), bytes: [true] }).plan
  assert.equal(noBoard?.chapters.some((c) => c.board), false)
  // Without the voice its introduction goes too; three chapters are still a package.
  assert.equal(applyTvFacts(plan, { lines: all, bytes: [false] }).plan?.chapters.length, 3)
})

test('whose face may be shown: names must be in the clip, and both lists need the second check', () => {
  const plan = checkTv(script(), src).plan!
  assert.deepEqual(plan.clipPeopleSure, [true, true])
  assert.deepEqual(checkTv(script({ clip_people: [[], ['राहुल गांधी']] }), src).plan?.clipPeopleSure, [true, false])
  assert.deepEqual(checkTv(script({ clip_people: undefined }), src).plan?.clipPeopleSure, [false, false])
  const lines = tvLines(plan).map(() => true)
  const sure = applyTvFacts(plan, { lines, bytes: [true], clip_people: [true, true], chapter_people: [true, true, true, false] }).plan!
  assert.deepEqual(sure.clipPeopleSure, [true, true])
  assert.deepEqual(sure.chapters.map((c) => c.people), [[], [], ['इमरान मसूद'], null])
  assert.deepEqual(applyTvFacts(plan, { lines, bytes: [true] }).plan?.clipPeopleSure, [false, false])
})

test('a speaker needs a name that the clip itself gives', () => {
  const other = script({}, { 2: { byte: { from: 1, to: 2, name: 'राहुल गांधी', post: 'सांसद', role: 'official' } } })
  assert.match(checkTv(other, src, true).issues.join(), /only introduces a speaker/)
})

test('the prompts carry the source and its limits; an unusable request is refused', () => {
  assert.match(tvPrompt(src).system, /at most 700 characters/)
  assert.match(tvFactPrompt(checkTv(script(), src).plan!, src).user, /44 सीटों वाले/)
  assert.equal(readTvSource({ clips: [], maxChars: 500 }), null)
  assert.equal(readTvSource({ clips: [{ title: 'क', text: 'ख' }], maxChars: 50 }), null)
})

test('a bare post gets its organisation from the clip\'s own text, or is left out', () => {
  const text = 'मौलाना यासूब अब्बास \n जनरल सेक्रेटरी,ऑल इंडिया शिया पर्सनल लॉ बोर्ड \n'
  assert.equal(fullPost('जनरल सेक्रेटरी', text), 'जनरल सेक्रेटरी, ऑल इंडिया शिया पर्सनल लॉ बोर्ड')
  assert.equal(fullPost('जनरल सेक्रेटरी', 'यासूब अब्बास का बयान आया है।'), '')
  assert.equal(fullPost('राष्ट्रीय प्रवक्ता', 'राष्ट्रीय प्रवक्ता, भाजपा'), 'राष्ट्रीय प्रवक्ता, भाजपा')
  assert.equal(fullPost('सांसद, कांग्रेस', text), 'सांसद, कांग्रेस')
  assert.equal(fullPost('विधायक', text), 'विधायक')
  assert.equal(fullPost('शिया धर्मगुरु', text), 'शिया धर्मगुरु')
  assert.equal(fullPost('', text), '')
})
