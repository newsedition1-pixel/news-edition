import { test } from 'node:test'
import assert from 'node:assert/strict'
import { dispatchBody, slotLang } from './slots'

test('each Vercel cron schedule maps to its slot language', () => {
  assert.equal(slotLang('30 3 * * *', null), 'hi')
  assert.equal(slotLang('30 8 * * *', null), 'en')
  assert.equal(slotLang('0 14 * * *', null), 'hi')
})

test('the schedule header wins over a lang parameter', () => {
  assert.equal(slotLang('30 8 * * *', 'hi'), 'en')
})

test('another caller can name the language', () => {
  assert.equal(slotLang(null, 'en'), 'en')
  assert.equal(slotLang('', 'hi'), 'hi')
})

test('nothing else names a slot', () => {
  assert.equal(slotLang('*/2 * * * *', null), null)
  assert.equal(slotLang(null, 'fr'), null)
  assert.equal(slotLang(undefined, undefined), null)
})

test('a slot run is a real, scheduled run on master, never a test', () => {
  assert.deepEqual(dispatchBody('en'), { ref: 'master', inputs: { lang: 'en', test: 'false', publish: 'off', scheduled: 'true' } })
})
