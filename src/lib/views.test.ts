import { test } from 'node:test'
import assert from 'node:assert/strict'
import { isLikelyBot, validSlug } from './views'

test('isLikelyBot keeps crawlers and scripts out, lets browsers in', () => {
  assert.equal(isLikelyBot('Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)'), true)
  assert.equal(isLikelyBot('facebookexternalhit/1.1'), true)
  assert.equal(isLikelyBot('curl/8.4.0'), true)
  assert.equal(isLikelyBot(''), true)
  assert.equal(isLikelyBot('Mozilla/5.0 (Linux; Android 14; SM-S918B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36'), false)
  assert.equal(isLikelyBot('Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1'), false)
})

test('validSlug accepts article slugs only', () => {
  assert.equal(validSlug('rbi-keeps-repo-rate-unchanged-2026'), 'rbi-keeps-repo-rate-unchanged-2026')
  assert.equal(validSlug('दिल्ली-में-बारिश'), 'दिल्ली-में-बारिश')
  assert.equal(validSlug('../etc/passwd'), null)
  assert.equal(validSlug('Upper-Case'), null)
  assert.equal(validSlug(42), null)
})
