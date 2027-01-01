import test from 'node:test'
import assert from 'node:assert/strict'
import { applyBulletinFacts, checkBulletin, EVENING, UP_WORDS } from './bulletinPlan'
import { enoughForMorning, MORNING, morningPrompt, usefulFirst } from './morningPlan'

const clips = Array.from({ length: 5 }, (_, i) => ({ id: String(i), title: `लखनऊ में नेता ${i} बोले, सरकार जवाब दे`, text: 'लखनऊ, यूपी: प्रेस वार्ता' }))
const articles = Array.from({ length: 12 }, (_, i) => ({ id: `a${i}`, title: `Lucknow officials announce measure ${i}`, text: 'Uttar Pradesh government said on Friday.' }))
const script = Array.from({ length: 50 }, () => 'खबर').join(' ')
const pick = (id: string) => ({ id, headline: 'लखनऊ में बड़ा फैसला', place: 'लखनऊ', speaker: '', post: '', points: ['पहली बात'], quote: '', script })

test('the morning edition mixes clips and reports in the order given, within its limits', () => {
  const ids = ['a0', '0', 'a1', '1', 'a2', 'a3', '2', 'a4', 'a5', 'a6', 'a7', 'a8', 'a9']
  const plan = checkBulletin({ stories: ids.map(pick), rundown: ['0', '1', '2'], intro: 'सुप्रभात। यूपी बुलेटिन में आपका स्वागत है।', outro: 'आपकी राय क्या है?' }, clips, articles, MORNING)
  assert.ok(plan)
  assert.deepEqual(plan.stories.map((s) => s.id), ids)
  assert.deepEqual(plan.rundown, ['0', '1', '2'])
  assert.equal(checkBulletin({ stories: ids.slice(0, 11).map(pick) }, clips, articles, MORNING), null)
})

test('the evening edition is as it was: reports only fill up to six', () => {
  const plan = checkBulletin({ stories: ['a0', '0', '1', '2', '3', '4', 'a1'].map(pick) }, clips, articles)
  assert.ok(plan)
  assert.deepEqual(plan.stories.map((s) => s.id), ['0', '1', '2', '3', '4', 'a0'])
  assert.equal(EVENING.min, 6)
})

test('a fact check that drops too many stories leaves no edition', () => {
  const ids = ['0', '1', '2', '3', '4', ...articles.slice(0, 9).map((a) => a.id)]
  const plan = checkBulletin({ stories: ids.map(pick), rundown: ['0', '1', '2'] }, clips, articles, MORNING)
  assert.ok(plan)
  assert.equal(applyBulletinFacts(plan, { supported: ids.map((_, i) => i > 0) }, MORNING)?.stories.length, 13)
  assert.equal(applyBulletinFacts(plan, { supported: ids.map((_, i) => i > 2) }, MORNING), null)
})

test('UP stories are recognised in English too', () => {
  assert.ok(UP_WORDS.test('Akhilesh Yadav addresses rally'))
  assert.ok(UP_WORDS.test('Fog in Lucknow'))
  assert.ok(!UP_WORDS.test('Support for startups in Kerala'))
  assert.ok(enoughForMorning(clips, articles))
  assert.ok(!enoughForMorning([], articles.slice(0, 11)))
})

test('useful stories come first, the rest keep their order', () => {
  const s = (headline: string) => ({ headline, script: '' })
  assert.deepEqual(usefulFirst([s('सपा की सूची'), s('राशन की नई तारीख'), s('कानपुर में चोरी'), s('कोहरे का अलर्ट')]).map((x) => x.headline), ['राशन की नई तारीख', 'कोहरे का अलर्ट', 'सपा की सूची', 'कानपुर में चोरी'])
})

test('the prompt carries the sources and the last rejection', () => {
  const p = morningPrompt(clips, articles, 'आवाज़ धीमी थी')
  assert.match(p.user, /a11: Lucknow/)
  assert.match(p.system, /आवाज़ धीमी थी/)
  assert.match(p.system, /12 to 18/)
})
