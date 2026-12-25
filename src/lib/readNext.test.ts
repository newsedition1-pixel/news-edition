import test from 'node:test'
import assert from 'node:assert/strict'
import { pickReadNext, type ReadNextCandidate } from './readNext'

const d = (h: number) => new Date(Date.UTC(2026, 11, 25, h))
const c = (id: number, tags: string[], categoryId: number | null, h: number, title = `Story ${id}`): ReadNextCandidate => ({ id, slug: `s${id}`, title, tags, categoryId, publishedAt: d(h) })
const current = { slug: 's0', title: 'Story 0', tags: ['Cauvery water dispute', 'Karnataka', 'News'], categoryId: 2 }

test('shared topic tags come first, then same category, then newest', () => {
  const picks = pickReadNext(current, [
    c(1, ['Sports'], 5, 10),
    c(2, ['Karnataka'], 7, 1),
    c(3, [], 2, 3),
    c(4, ['Cauvery water dispute', 'Karnataka'], 9, 0),
    c(5, ['News'], 5, 12),
  ])
  assert.deepEqual(picks.map((p) => p.id), [4, 2, 3, 5])
})

test('generic tags do not count, the article itself and repeat headlines are left out', () => {
  const picks = pickReadNext(current, [
    { ...c(0, ['Karnataka'], 2, 9) },
    c(6, ['news', 'India'], 5, 9),
    c(7, ['Karnataka'], 2, 8, 'Same headline'),
    c(8, ['Karnataka'], 2, 7, 'same headline'),
    c(9, [], null, 6, 'Story 0'),
  ], 4)
  assert.deepEqual(picks.map((p) => p.id), [7, 6])
})
