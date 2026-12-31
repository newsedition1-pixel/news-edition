import test from 'node:test'
import assert from 'node:assert/strict'
import { checkTake, takePrompt } from './iansTake'

const pieces = [
  { start: 0, end: 5, text: 'जो भी राष्ट्रवादी मुसलमान हैं वो हमेशा' },
  { start: 5, end: 10, text: 'अखिलेश यादव ने अपने पिता को हटाकर शासन प्राप्त किया।' },
  { start: 10, end: 15, text: 'औरंगजेब और अखिलेश यादव में कोई अंतर नहीं है।' },
  { start: 15, end: 20, text: 'और' },
]

test('a complete statement with a spoken quote is taken', () => {
  assert.deepEqual(checkTake({ ok: true, from: 2, to: 3, headline: 'हिमंता सरमा: “औरंगजेब और अखिलेश में कोई अंतर नहीं”' }, pieces, 12), { take: { start: 5, end: 15, headline: 'हिमंता सरमा: “औरंगजेब और अखिलेश में कोई अंतर नहीं”' } })
})

test('no statement, an unspoken quote, a bad range or an agency name are refused', () => {
  const why = (raw: unknown, max = 12) => 'why' in checkTake(raw, pieces, max)
  assert.ok(why({ ok: false, why: 'names only' }))
  assert.ok(why({ ok: true, from: 2, to: 3, headline: 'सरमा: “मुगल को धक्का देकर निकालना है”' }))
  assert.ok(why({ ok: true, from: 3, to: 9, headline: 'हिमंता सरमा का बयान' }))
  assert.ok(why({ ok: true, from: 1, to: 4, headline: 'हिमंता सरमा का बयान' }))
  assert.ok(why({ ok: true, from: 2, to: 2, headline: 'IANS से हिमंता सरमा का बयान' }))
  assert.ok(why(null))
})

test('the prompt numbers the pieces and names the limit', () => {
  const p = takePrompt('शीर्षक', 'x', pieces, 12)
  assert.match(p.user, /2 \[5\.0-10\.0 s\]/)
  assert.match(p.system, /at most 12 seconds/)
})
