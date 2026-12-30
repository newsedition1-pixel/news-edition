import test from 'node:test'
import assert from 'node:assert/strict'
import { captionSegments } from './transcribePure'

test('captionSegments keeps Hindi segments in order and drops other scripts, repeats and bad times', () => {
  const raw = {
    segments: [
      { start: 0, end: 2.5, text: ' देखिए गठबंधन की बात है ' },
      { start: 2.5, end: 4, text: 'دیکھیے یہ بات' },
      { start: 4, end: 6, text: 'देखिए गठबंधन की बात है' },
      { start: 6, end: 5, text: 'गलत समय' },
      { start: 7, end: 9, text: 'BJP 2027 में हारेगी, यह तय है' },
    ],
  }
  assert.deepEqual(captionSegments(raw), [
    { start: 0, end: 2.5, text: 'देखिए गठबंधन की बात है' },
    { start: 7, end: 9, text: 'BJP 2027 में हारेगी, यह तय है' },
  ])
})

test('captionSegments answers nothing for an answer with no segments', () => {
  assert.deepEqual(captionSegments(null), [])
  assert.deepEqual(captionSegments({ text: 'x' }), [])
})
