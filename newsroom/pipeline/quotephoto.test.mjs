import test from 'node:test'
import assert from 'node:assert/strict'
import { tooOld } from './quotephoto.mjs'

test('tooOld: the latest year in Commons\' date text counts; no year or no limit keeps the photo', () => {
  const now = new Date('2027-01-01T00:00:00Z')
  assert.equal(tooOld('2006-04-21', 12, now), true)
  assert.equal(tooOld('<time datetime="2024-07-30">30 July 2024</time>', 12, now), false)
  assert.equal(tooOld('Taken in 1998, scanned 2016', 12, now), false)
  assert.equal(tooOld('Unknown date', 12, now), false)
  assert.equal(tooOld(undefined, 12, now), false)
  assert.equal(tooOld('2006-04-21', 0, now), false)
})
