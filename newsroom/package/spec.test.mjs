import test from 'node:test'
import assert from 'node:assert/strict'
import { backgrounds, buildSpec } from './spec.mjs'
import { CLIPS } from './backgrounds.mjs'

test('backgrounds: the chosen picture, never the same twice in a row, places stand in for what was not found', () => {
  const photos = { p1: {}, b1: {}, b2: {}, c_flag: {} }
  const got = backgrounds([{ bg: 'b1' }, { bg: 'b1' }, { clip: 'flag' }, { bg: 'b3' }, {}, { clip: 'rain' }], photos)
  assert.equal(got[0], 'b1')
  assert.equal(got[2], 'c_flag')
  got.forEach((k, i) => i && assert.notEqual(k, got[i - 1]))
  assert.ok(got.every((k) => ['b1', 'b2', 'c_flag'].includes(k)))
  assert.deepEqual(backgrounds([{ bg: 'b1' }, {}], {}), ['', ''])
})

test('buildSpec: a change scene carries both people, with and without a photo', () => {
  const pkg = { people: [{ key: 'p1', name: 'क', role: 'र' }, { key: 'p2', name: 'ख', role: '' }], scenes: [{ type: 'change', title: 'ट', out: 'p1', in: 'p2', out_label: 'हटे', in_label: 'आए' }] }
  const s = buildSpec(pkg, [{ len: 5, words: [] }], { p1: {} }, new Date('2027-01-01T00:00:00Z')).scenes[0]
  assert.equal(s.from, 'p1')
  assert.equal(s.to, undefined)
  assert.equal(s.to_info.name, 'ख')
  assert.equal(s.from_label, 'हटे')
})

test('clips: a stock clip is used only when its own title says what it shows', () => {
  assert.ok(CLIPS.flag[1].test('https://www.pexels.com/video/indian-flag-waving-123/'))
  assert.ok(!CLIPS.flag[1].test('https://www.pexels.com/video/american-flag-waving-123/'))
  assert.ok(!CLIPS.train[1].test('https://www.pexels.com/video/train-in-switzerland-5/'))
})
