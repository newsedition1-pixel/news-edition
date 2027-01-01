import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { assertPassed, cutPoints, frameTimesFor, kindOfSlug, qualityGate } from './quality.mjs'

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
