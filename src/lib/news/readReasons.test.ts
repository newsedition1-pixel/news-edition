import { test } from 'node:test'
import assert from 'node:assert/strict'
import { describeAttempt, unreadableDetail } from './readReasons'

test('a blocked page, a timeout, a paywall and a short report each get their own reason', () => {
  assert.equal(describeAttempt({ url: 'https://www.ndtv.com/cricket/x-1', reason: 'HTTP 403' }, 250), 'ndtv.com: HTTP 403')
  assert.equal(describeAttempt({ url: 'https://timesofindia.indiatimes.com/sports/x', reason: 'no answer within 12000 ms' }, 250), 'timesofindia.indiatimes.com: no answer within 12000 ms')
  assert.equal(describeAttempt({ url: 'https://www.hindustantimes.com/x', wordCount: 120, paywalled: true }, 250), 'hindustantimes.com: paywall')
  assert.equal(describeAttempt({ url: 'https://www.indiatoday.in/x', wordCount: 180 }, 250), 'indiatoday.in: 180 words (needs 250)')
  assert.equal(describeAttempt({ url: 'https://www.thehindu.com/x', wordCount: 340 }, 250), 'thehindu.com: 340 words, readable')
})

test('a page that did not load and gave no reason, or a bad URL, still gets a line', () => {
  assert.equal(describeAttempt({ url: 'https://scroll.in/x' }, 250), 'scroll.in: not loaded')
  assert.equal(describeAttempt({ url: 'not a url', reason: 'host not trusted' }, 250), 'invalid url: host not trusted')
})

test('the detail lists the reports in order, at most six, and says when the usable ones are too few words', () => {
  const attempts = Array.from({ length: 8 }, (_, i) => ({ url: `https://site${i}.example/x`, reason: 'HTTP 403' }))
  assert.equal(unreadableDetail(attempts, { minWords: 250 }).split('; ').length, 6)
  const short = unreadableDetail([{ url: 'https://www.thehindu.com/x', wordCount: 300 }, { url: 'https://www.ndtv.com/x', reason: 'HTTP 403' }], {
    minWords: 250,
    usableWords: 300,
    minTotal: 350,
  })
  assert.equal(short, 'usable reports add up to 300 words (needs 350); thehindu.com: 300 words, readable; ndtv.com: HTTP 403')
  // Nothing usable: no "add up" sentence.
  assert.equal(unreadableDetail([{ url: 'https://www.ndtv.com/x', reason: 'HTTP 403' }], { minWords: 250, usableWords: 0, minTotal: 350 }), 'ndtv.com: HTTP 403')
})
