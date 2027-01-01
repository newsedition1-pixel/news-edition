import test from 'node:test'
import assert from 'node:assert/strict'
import { placeOf, qualityCheck } from './bulletin.mjs'

test('no quality gate in the code: a fail, so nothing is uploaded', async () => {
  const r = await qualityCheck('x.mp4', { kind: 'bulletin' }, () => Promise.reject(new Error('Cannot find module')))
  assert.equal(r.pass, false)
  assert.equal(r.missing, true)
})

test('the gate decides when it is there', async () => {
  const seen = []
  const gate = async (file, meta) => { seen.push([file, meta.kind]); return { pass: true, reasons: [] } }
  const r = await qualityCheck('b.mp4', { kind: 'bulletin' }, async () => ({ qualityGate: gate }))
  assert.equal(r.pass, true)
  assert.deepEqual(seen, [['b.mp4', 'bulletin']])
})

test('place line from the clip text', () => {
  assert.equal(placeOf('मुरादाबाद, यूपी: हिमंता सरमा ने कहा'), 'मुरादाबाद, उत्तर प्रदेश')
  assert.equal(placeOf('no place here'), '')
})

test('a still top (title card) measures near 0, moving footage high', async () => {
  const { topMotion } = await import('./bulletin.mjs')
  const still = [Buffer.alloc(100, 200), Buffer.alloc(100, 200), Buffer.alloc(100, 201)]
  const moving = [Buffer.alloc(100, 20), Buffer.alloc(100, 90), Buffer.alloc(100, 40)]
  assert.ok(topMotion(still, 100) < 1)
  assert.ok(topMotion(moving, 100) > 30)
})
