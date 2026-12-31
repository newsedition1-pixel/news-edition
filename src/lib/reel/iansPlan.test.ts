import test from 'node:test'
import assert from 'node:assert/strict'
import { applyFacts, checkPlan, factPrompt, planPrompt, planSkip } from './iansPlan'

const clips = [
  { id: 'a', title: 'गठबंधन पर अखिलेश यादव बोले, बिना क्लाइमेक्स के ऐंड नहीं होता' },
  { id: 'b', title: 'केशव मौर्य ने कहा, सपा-कांग्रेस का गठबंधन टूटेगा' },
  { id: 'c', title: 'लखनऊ में कोहरा' },
]

test('a pair plan keeps known ids and Hindi questions', () => {
  const p = checkPlan('pair', { ids: ['a', 'b', 'zz', 'a'], hook: 'सपा-कांग्रेस गठबंधन पर किसने क्या कहा?', outro: 'आप किसकी बात से सहमत हैं?' }, clips)
  assert.deepEqual(p, { ids: ['a', 'b'], hook: 'सपा-कांग्रेस गठबंधन पर किसने क्या कहा?', outro: 'आप किसकी बात से सहमत हैं?', intro: '', links: [''] })
})

test('plans with too few clips, English, agency names or claims are refused', () => {
  assert.equal(checkPlan('pair', { ids: ['a'], hook: 'क्या कहा?', outro: 'आप?' }, clips), null)
  assert.equal(checkPlan('pair', { ids: ['a', 'b'], hook: 'Who said what?', outro: 'आप?' }, clips), null)
  assert.equal(checkPlan('pair', { ids: ['a', 'b'], hook: 'IANS पर किसने क्या कहा?', outro: 'आप?' }, clips), null)
  assert.equal(checkPlan('roundup', { ids: ['a', 'b'], hook: 'आज UP में क्या हुआ?', outro: 'आप?' }, clips), null)
  assert.equal(checkPlan('pair', { ids: ['a', 'b'], hook: 'अखिलेश का झूठा दावा?', outro: 'आप?' }, clips), null)
})

test('the prompt lists every clip and asks for JSON', () => {
  const p = planPrompt('roundup', clips)
  assert.match(p.user, /a: गठबंधन/)
  assert.match(p.system, /JSON/)
})

test('narration lines are kept when clean and dropped when unsupported', () => {
  const p = checkPlan('pair', { ids: ['a', 'b'], hook: 'गठबंधन पर किसने क्या कहा?', outro: 'आप किसके साथ हैं?', intro: 'सपा-कांग्रेस गठबंधन पर अखिलेश यादव ने बयान दिया।', links: ['वहीं केशव मौर्य ने पलटवार किया।', 'extra'] }, clips)!
  assert.equal(p.intro, 'सपा-कांग्रेस गठबंधन पर अखिलेश यादव ने बयान दिया।')
  assert.deepEqual(p.links, ['वहीं केशव मौर्य ने पलटवार किया।'])
  const f = factPrompt(p, clips)
  assert.match(f.user, /0: सपा/)
  assert.match(f.user, /1: वहीं/)
  assert.deepEqual(applyFacts(p, { supported: [true, false] }).links, [''])
  assert.equal(applyFacts(p, { supported: [false, true] }).intro, '')
  assert.equal(applyFacts(p, null).intro, '')
})

test('English or agency words in narration are dropped', () => {
  const p = checkPlan('pair', { ids: ['a', 'b'], hook: 'गठबंधन पर किसने क्या कहा?', outro: 'आप?', intro: 'IANS के मुताबिक अखिलेश ने कहा', links: ['Then BJP replied'] }, clips)!
  assert.equal(p.intro, '')
  assert.deepEqual(p.links, [''])
})

test('a bulletin plan takes 5 to 10 clips with a narrator line for each later clip', () => {
  const many = Array.from({ length: 12 }, (_, i) => ({ id: String(i), title: `लखनऊ में खबर ${i}` }))
  const ids = many.map((c) => c.id)
  const ok = checkPlan('bulletin', { ids, hook: 'आज UP की बड़ी खबरें', outro: 'आपके लिए आज की सबसे बड़ी खबर कौन सी है?', intro: 'आज के बुलेटिन में लखनऊ की खबरें।', links: ids.slice(1).map((i) => `अब खबर ${i}।`) }, many)
  assert.equal(ok?.ids.length, 10)
  assert.equal(ok?.links.length, 9)
  assert.equal(ok?.links[0], 'अब खबर 1।')
  assert.equal(checkPlan('bulletin', { ids: ids.slice(0, 4), hook: 'आज UP की बड़ी खबरें', outro: 'आप?' }, many), null)
  assert.match(planPrompt('bulletin', many).system, /5 to 10 clips/)
})

test('planSkip tells a missing answer from a model that found no same-story pair', () => {
  assert.equal(planSkip('pair', null, clips), 'ai-no-answer')
  assert.equal(planSkip('pair', { ids: [] }, clips), 'no-group')
  assert.equal(planSkip('pair', { ids: ['a', 'zz'] }, clips), 'too-few-clips-chosen')
  assert.equal(planSkip('pair', { ids: ['a', 'b'], hook: 'Who?', outro: 'आप?' }, clips), 'hook-or-outro-failed-checks')
})
