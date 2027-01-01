import { test } from 'node:test'
import assert from 'node:assert/strict'
import { describeSmtpError, mailTestWait, maskEmail, parseMailTestLog, parseResetLog, takeResetSlot, MAIL_TEST_GAP_MS } from './check'

const NOW = Date.UTC(2027, 0, 1, 7, 0)
const MIN = 60 * 1000

test('test mail: first press goes, a second within two minutes waits', () => {
  assert.equal(mailTestWait([], NOW), 0)
  assert.equal(mailTestWait([NOW - 30 * 1000], NOW), MAIL_TEST_GAP_MS - 30 * 1000)
  assert.equal(mailTestWait([NOW - 3 * MIN], NOW), 0)
})

test('test mail: at most five a day', () => {
  const five = [1, 2, 3, 4, 5].map((h) => NOW - h * 60 * MIN)
  assert.ok(mailTestWait(five, NOW) > 0)
  assert.equal(mailTestWait(five.slice(0, 4), NOW), 0)
  // the oldest falls out after a day
  assert.equal(mailTestWait([NOW - 25 * 60 * MIN, ...five.slice(0, 4)], NOW), 0)
})

test('mask keeps two letters and the domain', () => {
  assert.equal(maskEmail('newsedition1@gmail.com'), 'ne••••@gmail.com')
  assert.equal(maskEmail('bad'), '••••')
})

test('SMTP error: one line with codes, never the password', () => {
  const err = Object.assign(new Error('Invalid login: 535-5.7.8 Username and Password not accepted'), {
    code: 'EAUTH', responseCode: 535, response: '535-5.7.8 Username and Password not accepted. For more information\n535 5.7.8 https://support.google.com',
  })
  assert.equal(describeSmtpError(err), 'EAUTH · 535 · 535-5.7.8 Username and Password not accepted. For more information')
  assert.equal(describeSmtpError(new Error('bad abcd1234 here'), 'abcd1234'), 'bad •••• here')
  assert.ok(describeSmtpError('x'.repeat(500)).length <= 200)
})

test('test log parses junk safely', () => {
  assert.deepEqual(parseMailTestLog('nope'), { times: [], last: null })
  assert.deepEqual(parseMailTestLog(JSON.stringify({ times: [1, 'x'], last: { at: 2, ok: true, to: 'a', detail: 'b' } })), { times: [1], last: { at: 2, ok: true, to: 'a', detail: 'b' } })
})

test('reset mails: three an hour per account, others unaffected, old entries dropped', () => {
  let log: Record<string, number[]> | null = {}
  for (let i = 0; i < 3; i++) {
    log = takeResetSlot(log!, 'u1', NOW + i * MIN)
    assert.ok(log)
  }
  assert.equal(takeResetSlot(log!, 'u1', NOW + 5 * MIN), null)
  assert.ok(takeResetSlot(log!, 'u2', NOW + 5 * MIN))
  const later = takeResetSlot(log!, 'u1', NOW + 63 * MIN)
  assert.ok(later)
  assert.deepEqual(later!.u1, [NOW + 63 * MIN])
  assert.deepEqual(parseResetLog('{"u":[1,"a"],"v":3}'), { u: [1] })
})
