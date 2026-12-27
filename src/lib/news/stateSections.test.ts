import { test } from 'node:test'
import assert from 'node:assert/strict'
import { planStateSections, STATE_SECTION_SLUGS, type SectionRow } from './stateSections'

const haryana: SectionRow = { id: 11, slug: 'haryana-news', name: 'Haryana News', parentId: 3, color: '#e11d48', sortOrder: 5 }
const up: SectionRow = { id: 40, slug: 'uttar-pradesh-news', name: 'Uttar Pradesh News', parentId: 3, color: '#e11d48', sortOrder: 6 }

test('owner 24 Dec 2026: "News" leaves the two names, the addresses stay', () => {
  const plan = planStateSections([haryana, up])
  assert.deepEqual(plan.renames, [
    { id: 11, slug: 'haryana-news', to: 'Haryana' },
    { id: 40, slug: 'uttar-pradesh-news', to: 'Uttar Pradesh' },
  ])
})

test('the five new sections are created under State, after Haryana and Uttar Pradesh, in the owner\'s order', () => {
  const plan = planStateSections([haryana, up])
  assert.deepEqual(plan.creates.map((c) => [c.slug, c.name, c.parentId, c.color, c.sortOrder]), [
    ['delhi-news', 'Delhi', 3, '#e11d48', 7],
    ['maharashtra-news', 'Maharashtra', 3, '#e11d48', 8],
    ['karnataka-news', 'Karnataka', 3, '#e11d48', 9],
    ['tamil-nadu-news', 'Tamil Nadu', 3, '#e11d48', 10],
    ['kerala-news', 'Kerala', 3, '#e11d48', 11],
  ])
  for (const c of plan.creates) assert.ok(c.description.length > 50 && !/\bnews edition\b/i.test(c.description))
})

test('a second run changes nothing', () => {
  const after: SectionRow[] = [
    { ...haryana, name: 'Haryana' },
    { ...up, name: 'Uttar Pradesh' },
    ...['delhi-news', 'maharashtra-news', 'karnataka-news', 'tamil-nadu-news', 'kerala-news'].map((slug, i) => ({ ...haryana, id: 50 + i, slug, name: slug, sortOrder: 7 + i })),
  ]
  assert.deepEqual(planStateSections(after), { renames: [], creates: [] })
})

test('a name an admin chose later, or a section switched off, is left alone', () => {
  const plan = planStateSections([
    { ...haryana, name: 'Haryana Samachar' },
    up,
    { ...haryana, id: 60, slug: 'kerala-news', name: 'Kerala (off)' },
  ])
  assert.deepEqual(plan.renames, [{ id: 40, slug: 'uttar-pradesh-news', to: 'Uttar Pradesh' }])
  assert.ok(!plan.creates.some((c) => c.slug === 'kerala-news'))
})

test('without Haryana there is no State parent to copy: nothing is created', () => {
  assert.deepEqual(planStateSections([up]).creates, [])
})

test('Uttar Pradesh is created with its new name when it is missing', () => {
  const plan = planStateSections([haryana])
  assert.equal(plan.creates[0].slug, 'uttar-pradesh-news')
  assert.equal(plan.creates[0].name, 'Uttar Pradesh')
  assert.equal(plan.creates[0].sortOrder, 6)
  assert.equal(STATE_SECTION_SLUGS.length, 7)
})
