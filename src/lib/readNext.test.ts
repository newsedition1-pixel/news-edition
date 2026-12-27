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

test('a story with no topic or section match still gets a Read next list from the newest stories (27 Dec 2026)', () => {
  // The first story of a new section, no shared tags: before, no Read next block and no link to any other story.
  const lone = { slug: 'pune', title: 'Pune pub firing suspect arrested', tags: ['Pune pub firing'], categoryId: 42 }
  const latest = [c(1, ['UP'], 3, 1), c(2, ['World'], 4, 5), c(3, [], 5, 3), c(4, [], 6, 4), c(5, [], 7, 2), { ...c(9, [], 42, 6), slug: 'pune', title: 'Pune pub firing suspect arrested' }]
  assert.deepEqual(pickReadNext(lone, [], 4, latest).map((p) => p.id), [2, 4, 3, 5])
  // The sidebar's stories are not repeated by the fill.
  assert.deepEqual(pickReadNext(lone, [], 4, latest, [2]).map((p) => p.id), [4, 3, 5, 1])
})

test('the fill only tops up: topic picks come first and nothing is listed twice', () => {
  const picks = pickReadNext(current, [c(4, ['Cauvery water dispute'], 9, 0)], 3, [c(4, ['Cauvery water dispute'], 9, 0), c(10, [], 1, 9, 'Story 4'), c(11, [], 1, 8)])
  assert.deepEqual(picks.map((p) => p.id), [4, 11])
  // A full list ignores the fill.
  const full = pickReadNext(current, [c(1, [], 2, 1), c(2, [], 2, 2)], 2, [c(3, [], 1, 9)])
  assert.deepEqual(full.map((p) => p.id), [2, 1])
})
