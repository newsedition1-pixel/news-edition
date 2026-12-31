import test from 'node:test'
import assert from 'node:assert/strict'
import { isNetworkError, netCause } from './netretry.mjs'

test('only a failed connection counts as a network error', () => {
  assert.equal(isNetworkError(new TypeError('fetch failed')), true)
  assert.equal(isNetworkError(new DOMException('timed out', 'TimeoutError')), false)
  assert.equal(isNetworkError(new Error('IANS list answered 500')), false)
})

test('the cause names the host and the code', () => {
  const e = new TypeError('fetch failed', { cause: Object.assign(new Error('getaddrinfo ENOTFOUND cms.iansnews.in'), { code: 'ENOTFOUND', hostname: 'cms.iansnews.in' }) })
  assert.equal(netCause(e), ' (cms.iansnews.in: ENOTFOUND)')
  assert.equal(netCause(new Error('x')), '')
})
