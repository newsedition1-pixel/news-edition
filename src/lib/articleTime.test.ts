import test from 'node:test'
import assert from 'node:assert/strict'
import { formatIstDateTime } from './utils'
import { hasAiCoverLabel, hideAiCoverLabel } from './news/contentFix'

test('the article time is Indian time, also between midnight and 5:30 AM', () => {
  assert.equal(formatIstDateTime('2026-12-31T19:30:00Z'), 'Friday, 1 January 2027, 1:00 AM IST')
  assert.equal(formatIstDateTime(new Date('2027-01-01T07:35:00Z')), 'Friday, 1 January 2027, 1:05 PM IST')
  assert.equal(formatIstDateTime(null), '')
  assert.equal(formatIstDateTime('nope'), '')
})

test('an illustrated cover is recognised by the line stored with the article', () => {
  const html = '<p>Text</p><p><em>Cover image: AI-generated illustration</em></p>'
  assert.ok(hasAiCoverLabel(html))
  assert.ok(!hasAiCoverLabel(hideAiCoverLabel(html)))
  assert.ok(!hasAiCoverLabel(null))
})
