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

test('a single clip: cut to its statement, left out without one, whole when nobody needs to speak', async () => {
  const { reelPart } = await import('./take.mjs')
  const title = '"अगर LoP विदेश दौरे पर चले गए तो कौन सी कयामत आ गई?"'
  const take = { headline: 'मोहिबुल्लाह नदवी: “कौन सी कयामत आ गई?”' }
  assert.deepEqual(reelPart({ title, kind: 'speech', captioned: true, take, edges: { start: 5.2, end: 25 } }), { stretch: '5.20-25.00', headline: take.headline })
  assert.match(reelPart({ title, kind: 'speech', captioned: true, take, edges: { start: 5, end: 9 } }).skip, /4 s/)
  assert.ok(reelPart({ title, kind: 'speech', captioned: true }).skip)
  assert.ok(reelPart({ title, kind: 'scenes', captioned: false }).skip)
  // A star at an airport, a temple crowd, a clip that could not be listened to: as before.
  assert.deepEqual(reelPart({ title: 'एयरपोर्ट पर अपने स्टाइलिश लुक में दिखे Ishaan Khatter', kind: 'speech', captioned: false }), {})
  assert.deepEqual(reelPart({ title: 'बाबुलनाथ मंदिर में उमड़े भक्त', kind: 'scenes', captioned: false }), {})
  assert.deepEqual(reelPart({ title, kind: 'unheard', captioned: false }), {})
})

test('left-out clips are remembered for a day', async () => {
  const { unfitNow } = await import('./take.mjs')
  const now = 1_000_000_000_000
  assert.deepEqual(unfitNow({ a: now - 3_600_000, b: now - 30 * 3_600_000 }, now), { a: now - 3_600_000 })
  assert.deepEqual(unfitNow(null, now), {})
})

test('a stretch is read strictly', async () => {
  const { readStretch } = await import('./cut.mjs')
  assert.deepEqual(readStretch('5.20-38.64'), { start: 5.2, end: 38.64 })
  for (const bad of ['', '5-38', '38.64-5.20', '5.20-6.00', '5.20-38.64; rm -rf x', undefined]) assert.equal(readStretch(bad), null)
})
