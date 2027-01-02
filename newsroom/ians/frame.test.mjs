import test from 'node:test'
import assert from 'node:assert/strict'
import { inner } from './frame.mjs'

const W = 180, H = 320
let seed = 7
const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648
/** Nine moments; change(x, y) = how much a pixel may change there. */
const clip = (change) => Array.from({ length: 9 }, () => Buffer.from(Array.from({ length: W * H }, (_, i) => 90 + Math.round(rnd() * change(i % W, Math.floor(i / W))))))

test('the footage inside a headline card is found, a little inside its edge', () => {
  const b = inner(clip((x, y) => (x >= 10 && x < 170 && y >= 66 && y < 311 ? 120 : 6)))
  assert.ok(b, 'card found')
  assert.ok(b.x * W > 10 && (b.x + b.w) * W < 170 && b.y * H > 66 && (b.y + b.h) * H < 311)
  assert.ok(b.w * W > 145 && b.h * H > 230)
})
test('plain footage, a still wall behind a speaker and a still picture stay as they are', () => {
  assert.equal(inner(clip(() => 120)), null)
  assert.equal(inner(clip((x, y) => (y > 40 && Math.abs(x - 90) < 60 ? 90 : 3))), null, 'speaker down to the lower edge')
  assert.equal(inner(clip((x, y) => (y < 60 ? 3 : 100))), null, 'only the top is still')
  assert.equal(inner(clip(() => 3)), null)
  assert.equal(inner([]), null)
})
