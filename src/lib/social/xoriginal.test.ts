import test from 'node:test'
import assert from 'node:assert/strict'
import { AUTO_LANES, originalAlertCap, originalPlanOn, originalPlanSkip } from './xoriginal'

test('the plan is on by default and one switch brings everything back', () => {
  assert.equal(originalPlanOn({}), true)
  assert.equal(originalPlanOn({ X_ORIGINAL_PLAN: ' OFF ' }), false)
  for (const lane of AUTO_LANES) {
    assert.match(originalPlanSkip(lane, { X_ORIGINAL_KEEP: 'none' }) ?? '', new RegExp(lane))
    assert.equal(originalPlanSkip(lane, { X_ORIGINAL_PLAN: 'off' }), null)
  }
})

test('IANS clips and statement cards go to X by default, the other automatic kinds do not', () => {
  for (const env of [{}, { X_ORIGINAL_KEEP: ' ' }]) assert.deepEqual(AUTO_LANES.filter((lane) => !originalPlanSkip(lane, env)), ['ians', 'quote'])
})

test('X_ORIGINAL_KEEP names the kinds that go to X', () => {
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
