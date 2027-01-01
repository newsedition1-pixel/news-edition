import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { assertPassed, betterTitle, cutPoints, frameTimesFor, kindOfSlug, qualityGate, quietestOf } from './quality.mjs'

test('a file the gate has not passed may not be uploaded', () => {
  const f = join(mkdtempSync(join(tmpdir(), 'q-')), 'a.mp4')
  writeFileSync(f, 'x')
  assert.throws(() => assertPassed(f), /quality/i)
})

test('a check that cannot run is a fail, never a pass', async () => {
  const f = join(mkdtempSync(join(tmpdir(), 'q-')), 'not-a-video.mp4')
  writeFileSync(f, 'nothing')
  const r = await qualityGate(f, { id: 'x', kind: 'clip', title: 'x' })
  assert.equal(r.pass, false)
  assert.equal(r.error, true)
  assert.equal(r.token, null)
  assert.throws(() => assertPassed(f))
})

test('the kind comes from the slug', () => {
  assert.equal(kindOfSlug('ians-pkg-2026-12-31-roundup-21'), 'package')
  assert.equal(kindOfSlug('haryana-sonipat-thar-asi-package-20261231'), 'package')
  assert.equal(kindOfSlug('ians-311226-ed-shorts-nia-sharma-spotted'), 'clip')
  assert.equal(kindOfSlug('topic-rbi-online-fraud'), 'textcard')
})

test('sound is cut at pauses, the whole length is covered', () => {
  assert.deepEqual(cutPoints(30, [[7, 7.4], [15, 15.2]], 8), [0, 7.2, 15.1, 23.1, 30])
  assert.deepEqual(cutPoints(5, [], 8), [0, 5])
})

test('frames run from the opening to the last second', () => {
  const t = frameTimesFor(60, 12)
  assert.equal(t.length, 12)
  assert.ok(t[0] <= 1 && t[11] >= 59)
})

test('with no silence the cut goes to the gap between two words, not into a word', () => {
  // A crowd that never falls silent, loud words over it and one gap from 4.5 to 4.7 s.
  const rate = 8000
  const pcm = new Int16Array(rate * 12)
  for (let i = 0; i < pcm.length; i++) pcm[i] = Math.sin(i * 0.3) * (i / rate > 4.5 && i / rate < 4.7 ? 1500 : 12000)
  const quietest = quietestOf(pcm, rate)
  const at = quietest(3, 7)
  assert.ok(at >= 4.5 && at <= 4.7, String(at))
  assert.equal(cutPoints(12, [], 5, quietest)[1], at)
  assert.equal(quietestOf(new Int16Array(0), rate)(3, 7), null)
})

test('a new title only when the title is the only fault, also when the desk says it twice', () => {
  const title = { desk: 'story', code: 'title', what: 'the title promises something the video does not have' }
  const words = { desk: 'story', code: 'story', what: 'The title asks when signing will happen, but the video gives no timing. (Title and 0:32)' }
  const fixes = { title: 'भारत-अमेरिका व्यापार समझौता: 500 अरब डॉलर का लक्ष्य' }
  assert.equal(betterTitle({ reasons: [title], fixes }), fixes.title)
  assert.equal(betterTitle({ reasons: [words, title], fixes }), fixes.title)
  assert.equal(betterTitle({ reasons: [words, title], fixes: {} }), '')
  assert.equal(betterTitle({ reasons: [words], fixes }), '')
  assert.equal(betterTitle({ reasons: [title, { desk: 'story', code: 'story', what: 'The speaker is not named.' }], fixes }), '')
  assert.equal(betterTitle({ reasons: [title, { desk: 'edit', code: 'edit', what: 'A sentence is cut off; the title is fine.' }], fixes }), '')
  assert.equal(betterTitle({ reasons: [title], fixes, error: true }), '')
  assert.equal(betterTitle({ reasons: [], fixes }), '')
})
