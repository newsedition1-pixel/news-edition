import test from 'node:test'
import assert from 'node:assert/strict'
import { bigExtra, bigNewsAllows, type BigInput } from './xbig'

const full: BigInput = { score: 68, sentToday: 10, bigToday: 0, sentLastHour: 0, ordinaryCap: 8, hardCap: 20, hourlyCap: 3, extra: 4, istHour: 13 }

test('a very big story goes after the ordinary limit, an ordinary one does not', () => {
  assert.equal(bigNewsAllows(full), true)
  assert.equal(bigNewsAllows({ ...full, score: 64 }), false)
  assert.equal(bigNewsAllows({ ...full, sentToday: 7 }), false, 'the ordinary limit decides while it has room')
})

test('the hard ceiling and the hourly limit hold for it too', () => {
  assert.equal(bigNewsAllows({ ...full, sentToday: 20 }), false)
  assert.equal(bigNewsAllows({ ...full, hardCap: 8 }), false)
  assert.equal(bigNewsAllows({ ...full, sentLastHour: 3 }), false)
})

test('four a day, the last one kept for the evening', () => {
  assert.equal(bigNewsAllows({ ...full, bigToday: 2 }), true)
  assert.equal(bigNewsAllows({ ...full, bigToday: 3 }), false)
  assert.equal(bigNewsAllows({ ...full, bigToday: 3, istHour: 18 }), true)
  assert.equal(bigNewsAllows({ ...full, bigToday: 4, istHour: 18 }), false)
})

test('one switch', () => {
  assert.deepEqual([bigExtra(undefined), bigExtra(''), bigExtra('off'), bigExtra('0'), bigExtra('2'), bigExtra('50'), bigExtra('x')], [4, 4, 0, 0, 2, 8, 4])
  assert.equal(bigNewsAllows({ ...full, extra: 0 }), false)
  assert.equal(bigNewsAllows({ ...full, extra: 0, istHour: 20 }), false)
})
