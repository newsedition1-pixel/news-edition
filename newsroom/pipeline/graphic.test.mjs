import test from 'node:test'
import assert from 'node:assert/strict'
import { GraphicSkip, frameCount, frameTimes, graphicFilterOn, youtubeGraphicGate } from './graphic.mjs'

test('6 frames normally, 8 for long videos or violent words', () => {
  assert.equal(frameCount(36, 'अखिलेश यादव का बयान'), 6)
  assert.equal(frameCount(90, 'अखिलेश यादव का बयान'), 8)
  assert.equal(frameCount(20, 'युवक की पिटाई'), 8)
})

test('frame times spread through the whole video', () => {
  const t = frameTimes(36, 6)
  assert.equal(t.length, 6)
  assert.equal(t[0], 3)
  assert.equal(t[5], 33)
  assert.ok(t.every((x) => x > 0 && x < 36))
})

test('YT_GRAPHIC_FILTER=off turns the check off; anything else keeps it on', async () => {
  assert.equal(graphicFilterOn({}), true)
  assert.equal(graphicFilterOn({ YT_GRAPHIC_FILTER: 'OFF' }), false)
  assert.equal(graphicFilterOn({ YT_GRAPHIC_FILTER: 'on' }), true)
  await youtubeGraphicGate('/nope.mp4', { title: 'x' }, { YT_GRAPHIC_FILTER: 'off' })
})

test('a video that cannot be checked is kept off YouTube, as a skip', async () => {
  await assert.rejects(youtubeGraphicGate('/no/such/file.mp4', { title: 'x' }, {}), (e) => e instanceof GraphicSkip && e.graphicSkip === true)
})
