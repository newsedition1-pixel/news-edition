import test from 'node:test'
import assert from 'node:assert/strict'
import { AUTO_LANES, dropAskLines, originalAlertCap, originalPlanOn, originalPlanSkip } from './xoriginal'

test('the plan is on by default and one switch brings everything back', () => {
  assert.equal(originalPlanOn({}), true)
  assert.equal(originalPlanOn({ X_ORIGINAL_PLAN: ' OFF ' }), false)
  for (const lane of AUTO_LANES) {
    assert.match(originalPlanSkip(lane, {}) ?? '', new RegExp(lane))
    assert.equal(originalPlanSkip(lane, { X_ORIGINAL_PLAN: 'off' }), null)
  }
})

test('single kinds can be let back on X', () => {
  const env = { X_ORIGINAL_KEEP: 'Quote, article' }
  assert.equal(originalPlanSkip('quote', env), null)
  assert.equal(originalPlanSkip('article', env), null)
  assert.ok(originalPlanSkip('ians', env))
})

test('English alerts: the plan only lowers the usual limit', () => {
  assert.equal(originalAlertCap(20, {}), 12)
  assert.equal(originalAlertCap(8, {}), 8)
  assert.equal(originalAlertCap(20, { X_ORIGINAL_ALERT_CAP: '15' }), 15)
  assert.equal(originalAlertCap(20, { X_ORIGINAL_ALERT_CAP: '0' }), 0)
  assert.equal(originalAlertCap(20, { X_ORIGINAL_ALERT_CAP: 'many' }), 12)
  assert.equal(originalAlertCap(20, { X_ORIGINAL_PLAN: 'off' }), 20)
})

test('requests to comment or follow are taken out, the news stays', () => {
  assert.equal(dropAskLines('दिल्ली के 3 चोर गिरफ्तार\nआपकी क्या राय है? कमेंट में बताइए।'), 'दिल्ली के 3 चोर गिरफ्तार')
  assert.equal(dropAskLines('बयान\n\nआप इस बयान से सहमत हैं? कमेंट में बताइए।'), 'बयान')
  assert.equal(dropAskLines('Rates held at 5.5%.\nFollow us for more.'), 'Rates held at 5.5%.')
  assert.equal(dropAskLines('क्या बोले शमी?'), 'क्या बोले शमी?')
  assert.equal(dropAskLines('RBI ने दर नहीं बदली। कमेंट में बताइए।'), 'RBI ने दर नहीं बदली।')
})
