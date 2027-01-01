import test from 'node:test'
import assert from 'node:assert/strict'
import { hookOf, kindOfClip, takeCaptions, takeEdges } from './take.mjs'

const w = (n) => Array.from({ length: n }, (_, i) => `शब्द${i}`).join(' ')

test('speech too short for captions is still speech; a few shouts are scenes; an unheard clip is neither', () => {
  assert.equal(kindOfClip([{ text: w(9) }], 15), 'speech')
  assert.equal(kindOfClip([{ text: w(14) }], 90), 'speech')
  assert.equal(kindOfClip([{ text: w(3) }], 30), 'scenes')
  assert.equal(kindOfClip([], 30), 'scenes')
  assert.equal(kindOfClip(null, 30), 'unheard')
})

test('only an estimated end moves to the gap in the voice, and never out of the clip', () => {
  const asked = []
  const quietest = (a, b) => { asked.push([a, b]); return 12.4 }
  assert.deepEqual(takeEdges({ start: 5, end: 12, loose: { start: false, end: true } }, quietest, 12.5), { start: 5, end: 12.4 })
  assert.deepEqual(asked, [[11.1, 12.5]])
  assert.deepEqual(takeEdges({ start: 5, end: 12 }, quietest, 40), { start: 5, end: 12 })
  assert.deepEqual(takeEdges({ start: 5, end: 12, loose: { start: false, end: true } }, () => null, 40), { start: 5, end: 12 })
})

test('captions run from the first to the last moment of the cut and hold only the words of the take', () => {
  const take = { start: 5, end: 12, loose: { start: false, end: true }, segments: [{ start: 5, end: 10, text: 'पहला' }, { start: 10, end: 12, text: 'दूसरा' }] }
  assert.deepEqual(takeCaptions(take, [], { start: 5, end: 12.4 }), [{ start: 0, end: 5, text: 'पहला' }, { start: 5, end: 7.4, text: 'दूसरा' }])
  // A site that does not send the words yet: the pieces inside the take.
  const said = [{ start: 0, end: 5, text: 'क' }, { start: 5, end: 10, text: 'ख' }]
  assert.deepEqual(takeCaptions({ start: 5, end: 10 }, said, { start: 5, end: 10 }), [{ start: 0, end: 5, text: 'ख' }])
})

test('a whole title becomes the opening line: no series name, no hashtag, nothing too long', () => {
  assert.equal(hookOf('बड़ी खबरें: यूसीसी और बुलडोजर पर किसने क्या कहा? #Shorts'), 'यूसीसी और बुलडोजर पर किसने क्या कहा?')
  assert.equal(hookOf('आज UP में क्या हुआ: लखनऊ से मेरठ तक की खबरें'), 'लखनऊ से मेरठ तक की खबरें')
  assert.equal(hookOf(''), '')
  assert.equal(hookOf('क'.repeat(80)), '')
})
