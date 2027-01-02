import test from 'node:test'
import assert from 'node:assert/strict'
import { applyStoryFacts, checkStory, readCard, readSource, repeatedLines, roundSpoken, storyFactPrompt, storyPrompt, strayNumbers, type StorySource } from './haryanaPlan'

const seg = (i: number, start: number, end: number, text: string, clip = 0) => ({ i, clip, start, end, text })
const src: StorySource = {
  title: 'करनाल में शराब के ठेके के बाहर फायरिंग',
  text: 'नमस्ते चौक के पास बाइक सवार 2 युवकों ने करीब 4 राउंड फायर किए। Byte : करण गोयल, एसपी, करनाल',
  place: 'करनाल',
  segments: [seg(0, 0, 6, 'करनाल में ताबड़तोड़ फायरिंग हुई है'), seg(1, 40, 46, 'हमें सूचना मिली थी'), seg(2, 46, 52, 'हमारी टीमें लगी हुई हैं'), seg(3, 52, 70, 'जल्द ही आरोपियों को पकड़ लेंगे'), seg(4, 0, 7, 'यहां रोज़ डर लगता है', 1)],
}
const good = {
  hook: 'करनाल में ठेके के बाहर किसने चलाई गोलियां?',
  headline: 'करनाल: नमस्ते चौक के पास फायरिंग',
  lines: ['करनाल में नमस्ते चौक के पास एक ठेके के बाहर फायरिंग हुई।', 'पुलिस के मुताबिक बाइक पर आए 2 युवकों ने गोलियां चलाईं। एसपी करण गोयल ने बताया।', 'पुलिस की टीमें जांच में जुटी हैं।'],
  bytes: [{ after: 2, from: 1, to: 2, speaker: 'करण गोयल, एसपी करनाल', role: 'official', headline: 'हमारी टीमें लगी हुई हैं' }],
  outro: 'क्या आपके इलाके में पुलिस गश्त काफी है?',
}

test('a good script passes, with the officer after the line that introduces him', () => {
  const { plan, issues } = checkStory(good, src)
  assert.deepEqual(issues, [])
  assert.equal(plan!.bytes[0], null)
  assert.deepEqual([plan!.bytes[1]!.start, plan!.bytes[1]!.end], [40, 52])
  assert.equal(plan!.bytes[1]!.captions[1].start, 6)
  assert.match(plan!.bytes[1]!.headline, /^करण गोयल, एसपी करनाल: “/)
})

test('a crime story says who says so, and carries no number or claim of its own', () => {
  const loose = checkStory({ ...good, lines: ['करनाल में गोलियां चलीं।', 'दो युवक भाग निकले।'], bytes: [] }, src)
  assert.match(loose.issues.join(), /who says so/)
  assert.match(checkStory({ ...good, lines: [...good.lines.slice(0, 2), 'पुलिस को 12 खोल मिले।'] }, src).issues.join(), /12/)
  assert.match(checkStory({ ...good, hook: 'IANS की खबर?' }, src).issues.join(), /agency/)
  assert.equal(checkStory(null, src).plan, null)
  assert.deepEqual(strayNumbers('४ राउंड, 1,000 रुपये', '4 राउंड और 1000 रुपये'), [])
})

test('a public-reaction clip shows as जनता की राय; bad quotes are left out, never made up', () => {
  const p = checkStory({ ...good, bytes: [{ after: 1, from: 4, to: 4, speaker: 'स्थानीय निवासी', role: 'official', headline: 'यहां रोज़ डर लगता है' }, ...good.bytes] }, src).plan!
  assert.equal(p.bytes[0]!.role, 'public')
  assert.match(p.bytes[0]!.headline, /^जनता की राय/)
  // Across two clips, unknown lines, no speaker, too long: none is used.
  for (const b of [{ after: 1, from: 3, to: 4, speaker: 'x' }, { after: 1, from: 9, to: 9, speaker: 'x' }, { after: 1, from: 1, to: 1, speaker: '' }, { after: 1, from: 3, to: 3, speaker: 'x' }]) assert.equal(checkStory({ ...good, bytes: [b] }, src).plan!.bytes.filter(Boolean).length, 0)
  // Nobody speaks after the closing line.
  assert.equal(checkStory({ ...good, bytes: [{ ...good.bytes[0], after: 3 }] }, src).plan!.bytes[2], null)
})

test('the fact check: the opening must hold, a doubtful line goes with its quote, silence means no package', () => {
  const plan = checkStory(good, src).plan!
  assert.equal(applyStoryFacts(plan, null).plan, null)
  assert.equal(applyStoryFacts(plan, { lines: [true, true, false, true, true], bytes: [true] }).plan, null)
  assert.equal(applyStoryFacts(plan, { lines: [true, true, true, true, true], bytes: [false] }).plan!.bytes.filter(Boolean).length, 0)
  const less = applyStoryFacts(plan, { lines: [true, true, true, false, true], bytes: [true] }).plan!
  assert.equal(less.lines.length, 2)
  assert.equal(less.bytes.filter(Boolean).length, 0)
  assert.equal(applyStoryFacts(plan, { lines: [true, true, true, false, false], bytes: [true] }).plan, null)
  assert.equal(applyStoryFacts(plan, { lines: [true, true, true, true, true], bytes: [true] }).plan!.bytes[1]!.start, 40)
})

test('prompts carry the source, and the request is read safely', () => {
  assert.match(storyPrompt(src).user, /4 \[public-reaction clip, 0\.0-7\.0\]/)
  assert.match(storyFactPrompt(checkStory(good, src).plan!, src).user, /0: करण गोयल/)
  assert.equal(readSource({ title: 'x' }), null)
  const r = readSource({ title: 'ख़बर', text: 'पूरी बात', segments: [{ start: 0, end: 2, text: 'हां' }, { start: 3, end: 1, text: 'नहीं' }, { start: 4, end: 6, text: 'दूसरा', clip: 1 }] })!
  assert.deepEqual(r.segments.map((s) => [s.i, s.clip]), [[0, 0], [2, 1]])
})

const pol: StorySource = {
  title: '“आदिवासी विरोधी है मोदी सरकार”',
  text: 'दिल्ली: कांग्रेस सांसद रणदीप सिंह सुरजेवाला ने आदिवासी मुद्दे पर केंद्र पर निशाना साधा।',
  second: 'भाजपा सांसद ने आरोपों को गलत बताया',
  place: 'हरियाणा', politics: true, voice: true,
  segments: [seg(0, 0, 8, 'इस सरकार की सोच आदिवासियों के खिलाफ है'), seg(1, 0, 7, 'ये आरोप पूरी तरह गलत हैं', 2)],
}
const polGood = {
  hook: 'सुरजेवाला ने सरकार पर क्या आरोप लगाया?', headline: 'आदिवासी मुद्दे पर सुरजेवाला का आरोप',
  lines: ['कांग्रेस सांसद रणदीप सुरजेवाला ने आदिवासी मुद्दे पर केंद्र पर आरोप लगाए।', 'भाजपा सांसद ने इन आरोपों को गलत बताया।', 'आप दोनों पक्ष सुन चुके हैं।'],
  bytes: [{ after: 1, from: 0, to: 0, speaker: 'रणदीप सुरजेवाला, कांग्रेस सांसद', role: 'official', headline: '' }, { after: 2, from: 1, to: 1, speaker: 'भाजपा सांसद', role: 'official', headline: '' }],
  outro: 'आप किसकी बात से सहमत हैं?',
}

test('politics: both sides speak, every claim has its owner, the leader must be heard', () => {
  const { plan, issues } = checkStory(polGood, pol)
  assert.deepEqual(issues, [])
  assert.deepEqual(plan!.bytes.map((b) => b?.clip ?? null), [0, 2, null])
  assert.match(storyPrompt(pol).system, /POLITICAL story/)
  assert.doesNotMatch(storyPrompt(src).system, /POLITICAL story/)
  assert.match(checkStory({ ...polGood, lines: ['सरकार आदिवासियों के खिलाफ है।', 'यह बड़ा मुद्दा है।'] }, pol).issues.join(), /who claims what/)
  assert.match(checkStory({ ...polGood, bytes: [] }, pol).issues.join(), /own words/)
  assert.equal(applyStoryFacts(plan!, { lines: [true, true, true, true, true], bytes: [false, false] }, true).plan, null)
  assert.ok(applyStoryFacts(plan!, { lines: [true, true, true, true, true], bytes: [true, false] }, true).plan)
})

test('the statement rules: no religious group or caste in any story, no call to violence from a leader', () => {
  assert.match(checkStory({ ...polGood, lines: [...polGood.lines.slice(0, 2), 'नेता ने कहा कि मुस्लिम वोट बंटे।'] }, pol).issues.join(), /religious group/)
  assert.match(checkStory({ ...polGood, lines: [...polGood.lines.slice(0, 2), 'नेता ने कहा गोली मार दो।'] }, pol).issues.join(), /violence/)
  // A police story may say that someone was shot.
  assert.deepEqual(checkStory({ ...good, lines: [...good.lines.slice(0, 2), 'पुलिस के मुताबिक हमलावर गोली मारकर भागे।'] }, src).issues, [])
})

test('large sums are said rounded, small figures keep their decimals', () => {
  assert.equal(roundSpoken('पहली किस्त में 576.32 करोड़ और दूसरी में 903.94 करोड़ रुपये, कुल 1,480.26 करोड़ रुपये।'), 'पहली किस्त में करीब 576 करोड़ और दूसरी में करीब 904 करोड़ रुपये, कुल करीब 1,480 करोड़ रुपये।')
  assert.equal(roundSpoken('लगभग ₹1,00,250.75 करोड़'), 'लगभग ₹1,00,251 करोड़')
  for (const same of ['2.5 लाख रुपये', '7.3 प्रतिशत', '99.5 करोड़', '904 करोड़', '150.5 किलोमीटर']) assert.equal(roundSpoken(same), same)
})

test('the number card: political stories only, figures of its own line and of the source, checked with the script', () => {
  const pol: StorySource = { ...src, politics: true, title: 'मुख्यमंत्री सैनी: पंचायतों को दो किस्तों में पैसा', text: 'पहली किस्त 576.32 करोड़ रुपये और दूसरी किस्त 903.94 करोड़ रुपये की है, मुख्यमंत्री ने कहा।' }
  const lines = ['मुख्यमंत्री ने कहा कि पंचायतों को पैसा मिला।', 'पहली किस्त 576.32 करोड़ और दूसरी 903.94 करोड़ रुपये की है।', 'विपक्ष का जवाब आना बाकी है।']
  const card = { line: 2, items: [{ label: 'पहली किस्त', value: '576.32 करोड़ रुपये' }, { label: 'दूसरी किस्त', value: '903.94 करोड़ रुपये' }] }
  assert.deepEqual(readCard(card, lines, pol), { line: 1, items: [{ label: 'पहली किस्त', value: '576.32 करोड़' }, { label: 'दूसरी किस्त', value: '903.94 करोड़' }] })
  assert.equal(readCard(card, lines, { ...pol, politics: false }), null)
  assert.equal(readCard({ ...card, line: 1 }, lines, pol), null)
  assert.equal(readCard({ ...card, items: [card.items[0]] }, lines, pol), null)
  assert.equal(readCard({ ...card, items: [card.items[0], { label: 'कुल', value: '1480.26 करोड़' }] }, lines, pol), null)
  assert.equal(readCard(null, lines, pol), null)
  const { plan, issues } = checkStory({ hook: 'पंचायतों को कितना पैसा मिला?', headline: 'सैनी: पंचायतों को दो किस्तें', lines, bytes: [], outro: 'क्या आपकी पंचायत में काम हुआ?', card }, pol)
  assert.deepEqual(issues, [])
  assert.match(storyFactPrompt(plan!, pol).user, /5: On-screen figures: पहली किस्त: 576.32 करोड़/)
  assert.match(storyPrompt(pol).system, /"card"/)
  assert.doesNotMatch(storyPrompt(src).system, /"card"/)
  const all = [true, true, true, true, true]
  const shown = applyStoryFacts(plan!, { lines: [...all, true], bytes: [] }).plan!
  assert.deepEqual(shown.card!.items[1], { label: 'दूसरी किस्त', value: '903.94 करोड़' })
  assert.match(shown.lines[1], /करीब 904 करोड़/)
  // Not confirmed, or its line dropped: the video goes without a card.
  assert.equal(applyStoryFacts(plan!, { lines: all, bytes: [] }).plan!.card, undefined)
  assert.equal(applyStoryFacts(plan!, { lines: [true, true, true, false, true, true], bytes: [] }).plan!.card, undefined)
})

test('a narrator who repeats what the person says is sent back once, and the last try may keep it', () => {
  const byte = { clip: 0, start: 0, end: 9, speaker: 'x', role: 'official' as const, headline: 'x', captions: [{ start: 0, end: 4, text: 'पंचायतों को आर्थिक रूप से' }, { start: 4, end: 9, text: 'आत्मनिर्भर बनाने के लिए हिस्सेदारी दी गई है' }] }
  assert.deepEqual(repeatedLines(['मुख्यमंत्री ने सरकार की नई व्यवस्था के बारे में बताया।', 'मुख्यमंत्री ने कहा कि पंचायतों को आर्थिक रूप से आत्मनिर्भर बनाने के लिए स्टांप ड्यूटी में हिस्सा मिलेगा।'], [byte, null]), [1])
  assert.deepEqual(repeatedLines(['करनाल में फायरिंग हुई।'], [null]), [])
  const again = { ...good, lines: [...good.lines.slice(0, 2), 'पुलिस ने कहा: हमें सूचना मिली थी हमारी टीमें लगी हुई हैं।'] }
  assert.match(checkStory(again, src, true).issues.join(), /line 3: the person says this themselves/)
  assert.ok(checkStory(again, src).plan)
  assert.ok(checkStory(good, src, true).plan)
  assert.match(storyPrompt({ ...src, note: 'said twice' }).user, /^An earlier version of this story was stopped by the quality check for: said twice/)
  assert.doesNotMatch(storyPrompt(src).user, /earlier version/)
  assert.equal(readSource({ title: 'क', text: 'ख', note: 'x'.repeat(900) })!.note!.length, 400)
})
