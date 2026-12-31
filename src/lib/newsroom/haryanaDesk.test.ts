import { test } from 'node:test'
import assert from 'node:assert/strict'
import { deskSlotTaken, haryanaRules, isHaryanaRow, pickHaryanaRows, toldPrompt } from './haryanaDesk'
import type { NewsroomRow } from './script'

const now = new Date('2026-12-31T08:45:00Z')
let id = 0
const row = (title: string, ageH = 5, over: Partial<NewsroomRow> = {}): NewsroomRow => ({
  id: ++id, slug: `s-${id}`, title, excerpt: null, content: `<p>${'word '.repeat(260)}</p>`, isBreaking: false, isFeatured: false,
  publishedAt: new Date(now.getTime() - ageH * 3_600_000), categorySlug: 'haryana-news', categoryName: 'Haryana News', ...over,
})
const titles = (rows: NewsroomRow[], log: Parameters<typeof pickHaryanaRows>[1] = [], politics = false) => pickHaryanaRows(rows, log, now, 5, politics).map((r) => r.title)

test('only stories set in Haryana count; the Haryana section also holds Chandigarh and Himachal stories', () => {
  assert.ok(isHaryanaRow(row('Haryana Governor removed, Punjab Governor gets additional charge')))
  assert.ok(isHaryanaRow(row('Toll glitches hold up traffic at Gurugram border', 5, { categorySlug: 'india' })))
  assert.ok(!isHaryanaRow(row('Himachal clears three road projects')))
  assert.ok(!isHaryanaRow(row('Chandigarh civic polls draw professionals')))
})

test('politics and daily life pass; harm, faith, launches and old or thin articles do not', () => {
  assert.deepEqual(titles([
    row('Haryana Assembly passes resolution on Delimitation Bill'),
    row('Rohtak shootout: two held in Haryana'),
    row('Leader killed in Jhajjar'),
    row('Haryana temple row reaches court'),
    row('DLF senior living project launched in Gurugram'),
    row('Haryana scheme for farmers begins', 60),
    row('Haryana exam dates out', 5, { content: '<p>Short.</p>' }),
    row('Rain and hail warning for Haryana farmers', 8),
  ]), ['Haryana Assembly passes resolution on Delimitation Bill', 'Rain and hail warning for Haryana farmers'])
})

test('the afternoon slot takes politics first, even when it is older', () => {
  const rows = [row('Hisar wrestler wins gold, new scheme for farmers and toll relief', 1), row('Haryana Governor removed', 40)]
  assert.equal(titles(rows, [], false)[0], rows[0].title)
  assert.equal(titles(rows, [], true)[0], rows[1].title)
})

test('an article used lately is left out, and one slot gets one 3D package', () => {
  const r = row('Haryana cabinet clears new pension rule')
  const entry = { articleId: r.id, slug: r.slug, lang: 'hi' as const, at: '2026-12-31T08:00:00Z', title: 'x', desk: 'haryana' as const }
  assert.deepEqual(titles([r], [entry]), [])
  assert.ok(deskSlotTaken([entry], now))
  assert.ok(!deskSlotTaken([{ ...entry, at: '2026-12-31T02:00:00Z' }], now))
  assert.ok(!deskSlotTaken([{ ...entry, desk: undefined }], now))
})

test('political stories carry the attribution and both-sides rules; everyone keeps the accused rule', () => {
  assert.match(haryanaRules(row('Haryana Governor removed')), /POLITICAL[\s\S]*no reason was given[\s\S]*do not name them/)
  assert.doesNotMatch(haryanaRules(row('Rain warning for Karnal')), /POLITICAL/)
  assert.match(toldPrompt(row('Haryana Governor removed'), ['हरियाणा के राज्यपाल हटाए गए']).user, /Earlier stories:\n- हरियाणा/)
})
