import test from 'node:test'
import assert from 'node:assert/strict'
import { ARTICLE_X_GAP_MS, QUOTE_X_GAP_MS, articleXGate, digestDue, digestLine, digestPick, digestThread, growthCap, growthOn, quoteXGate } from './xgrowth'
import type { ShareEntry } from './log'
import type { AlertRecord } from './xalert'
import type { QuoteLogEntry } from '../quotes/quotes'

/** 18:00 IST on 25 Dec 2026. */
const NOW = new Date('2026-12-25T12:30:00Z')
const ago = (ms: number) => new Date(NOW.getTime() - ms).toISOString()

test('switches and caps', () => {
  assert.equal(growthOn(undefined), true)
  assert.equal(growthOn(' OFF '), false)
  assert.equal(growthCap(undefined, 4), 4)
  assert.equal(growthCap('0', 4), 0)
  assert.equal(growthCap('99', 4), 40)
  assert.equal(growthCap('x', 5), 5)
})

const card = (id: string, at: string, x: boolean): QuoteLogEntry => ({ id, link: id, speaker: 's', quote: 'q', at, results: x ? { 'x-video': { ok: true, ref: '1' } } : { 'facebook-video': { ok: true } } })

test('quote cards on X: a few a day, 3 hours apart', () => {
  assert.equal(quoteXGate([], NOW, 4), null)
  assert.match(quoteXGate([card('a', ago(QUOTE_X_GAP_MS - 60_000), true)], NOW, 4) ?? '', /3 hours/)
  assert.equal(quoteXGate([card('a', ago(QUOTE_X_GAP_MS + 60_000), true)], NOW, 4), null)
  const four = [1, 4, 7, 10].map((h, i) => card(`c${i}`, ago(h * 3_600_000 + 1000), true))
  assert.match(quoteXGate(four, NOW, 4) ?? '', /4 quote cards a day/)
  // cards that skipped X do not count; yesterday does not count
  assert.equal(quoteXGate([card('a', ago(60_000), false), card('b', '2026-12-24T12:00:00Z', true)], NOW, 4), null)
  assert.match(quoteXGate([], NOW, 0) ?? '', /0 quote cards/)
})

const share = (at: string, reason: string, ok = true): ShareEntry => ({ id: Math.floor(Math.random() * 1e9), title: 't', at, dry: false, top: false, reason: '', results: { x: { ok } }, x: { format: 'post', link: true, image: true, reason } })

test('ordinary article posts on X: capped and spaced, breaking news not counted', () => {
  assert.equal(articleXGate([], NOW, false, 5), null)
  assert.match(articleXGate([share(ago(ARTICLE_X_GAP_MS - 60_000), 'every article: an ordinary post, with the article link')], NOW, false, 5) ?? '', /90 minutes/)
  assert.equal(articleXGate([share(ago(60_000), 'breaking news')], NOW, false, 5), null)
  const five = [2, 4, 6, 8, 10].map((h) => share(ago(h * 3_600_000), 'every article: an ordinary post, with the article link'))
  assert.match(articleXGate(five, NOW, false, 5) ?? '', /5 ordinary article posts/)
  assert.equal(articleXGate([share(ago(60_000), 'every article: x', false)], NOW, false, 5), null)
})

const alert = (over: Partial<AlertRecord>): AlertRecord => ({ at: ago(3_600_000), dry: false, status: 'sent', titles: ['t'], tweetId: '9', text: 'BREAKING: A long enough line about something that happened today in Delhi.\n\n#Delhi #NewsEdition', score: 40, ...over })

test('the evening thread', () => {
  assert.equal(digestDue(NOW), false)
  assert.equal(digestDue(new Date('2026-12-25T15:45:00Z')), true)
  assert.equal(digestDue(new Date('2026-12-25T17:45:00Z')), false)
  assert.equal(digestLine('BREAKING: Big news here.\n\n#A #B'), 'Big news here.')
  const recs = [
    alert({ score: 50, text: 'BREAKING: Story one is a very important event that happened.\n\n#One' }),
    alert({ score: 80, text: 'BREAKING: Story two is the most important event of the day.\n\n#Two' }),
    alert({ score: 90, lane: 'election', lang: 'hi', text: 'ब्रेकिंग: चुनाव की खबर जो बहुत बड़ी है और आज आई है।' }),
    alert({ score: 95, status: 'failed' }),
    alert({ score: 99, dry: true }),
    alert({ score: 70, at: '2026-12-24T10:00:00Z' }),
    alert({ score: 60, text: 'BREAKING: Story two is the most important event of the day.\n\n#Dup' }),
    alert({ score: 65, text: 'BREAKING: Someone died by suicide, police said.\n\nTele-MANAS 14416' }),
  ]
  const picked = digestPick(recs, NOW)
  assert.deepEqual(picked.map((r) => digestLine(r.text ?? '')), ['Story two is the most important event of the day.', 'Story one is a very important event that happened.'])
  const thread = digestThread(picked, new Date('2026-12-25T16:00:00Z'))
  assert.equal(thread.length, 4)
  assert.match(thread[0], /Today's 2 biggest stories, 25 Dec/)
  assert.equal(thread[1], '1/ Story two is the most important event of the day.')
  assert.match(thread[3], /@NewsEdition_1/)
  assert.ok(thread.every((t) => t.length <= 280))
  assert.ok(thread.every((t) => !/https?:/.test(t)))
})
