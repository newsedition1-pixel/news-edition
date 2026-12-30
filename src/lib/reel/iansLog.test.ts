import test from 'node:test'
import assert from 'node:assert/strict'
import { addIansEntry, iansHadSpeaker, parseIansLog, quoteCapWithIans } from './iansLog'

const NOW = Date.parse('2026-12-31T08:00:00Z')
const e = (slug: string, title: string, hoursAgo: number) => ({ slug, title, at: new Date(NOW - hoursAgo * 3_600_000).toISOString() })

test('the cards step down to 8 a day while IANS Reels go out, and back up when they stop', () => {
  assert.equal(quoteCapWithIans([], NOW, 20, undefined), 20)
  assert.equal(quoteCapWithIans([e('ians-a', 'x', 3)], NOW, 20, undefined), 8)
  assert.equal(quoteCapWithIans([e('ians-a', 'x', 3)], NOW, 20, '5'), 5)
  assert.equal(quoteCapWithIans([e('ians-a', 'x', 3)], NOW, 6, undefined), 6)
  assert.equal(quoteCapWithIans([e('ians-a', 'x', 30)], NOW, 20, undefined), 20)
})

test('a leader with a fresh IANS Reel gets no card for 6 hours', () => {
  const log = [e('ians-a', 'अखिलेश यादव: “बिना क्लाइमेक्स के ऐंड नहीं होता”', 2), e('ians-b', 'मायावती: “x”', 8)]
  assert.equal(iansHadSpeaker(log, NOW, 'अखिलेश यादव'), true)
  assert.equal(iansHadSpeaker(log, NOW, 'मायावती'), false)
  assert.equal(iansHadSpeaker(log, NOW, 'योगी आदित्यनाथ'), false)
})

test('the log keeps each Reel once and parses safely', () => {
  const log = addIansEntry(addIansEntry([], e('ians-a', 't', 1)), e('ians-a', 't', 0))
  assert.equal(log.length, 1)
  assert.deepEqual(parseIansLog('{bad'), [])
  assert.deepEqual(parseIansLog(JSON.stringify([{ slug: 1 }, ...log])), log)
})
