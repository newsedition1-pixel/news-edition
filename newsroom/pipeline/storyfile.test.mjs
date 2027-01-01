import { test } from 'node:test'
import assert from 'node:assert/strict'
import { needsStoryCopy, storyArgs, STORY_MAX } from './storyfile.mjs'

test('only agency Reels short enough for a story get a copy', () => {
  assert.ok(needsStoryCopy('ians-010127-ed-short-anil-rajbhar-reaction', 41.1))
  assert.ok(needsStoryCopy('ians-pkg-haryana-karnal-firing-2', 33.2))
  assert.ok(!needsStoryCopy('ians-pkg-haryana-karnal-firing-2', STORY_MAX + 0.1))
  assert.ok(!needsStoryCopy('topic-rohit-sharma-300th-odi', 20))
  assert.ok(!needsStoryCopy('ians-x', NaN))
})

test('the copy keeps the length and follows the platforms\' rules', () => {
  const a = storyArgs('in.mp4', 'out.mp4').join(' ')
  for (const want of ['delogo=', 'libx264', '-g 60', '-ar 48000', '-ac 2', '+faststart']) assert.ok(a.includes(want), want)
  assert.ok(!/ -t | -ss /.test(a))
})
