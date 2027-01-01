import test from 'node:test'
import assert from 'node:assert/strict'
import { placeOf, qualityCheck } from './bulletin.mjs'
import { spawnSync } from 'node:child_process'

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

// The sound rules (owner 1 Jan 2027: no leader's voice under the narrator, music lower) are checked on real renders by
// ians/test_bulletin_audio.py; it needs ffmpeg and Pillow, so it is skipped where they are missing.
test('bulletin sound: no clip sound under the narrator, music under the voice, byte alone', (t) => {
  const have = spawnSync('python3', ['-c', 'import PIL'], { encoding: 'utf8' }).status === 0 && spawnSync('ffmpeg', ['-version']).status === 0
  if (!have) return t.skip('ffmpeg or Pillow missing')
  const r = spawnSync('python3', ['-m', 'unittest', 'test_bulletin_audio'], { cwd: new URL('.', import.meta.url).pathname, encoding: 'utf8', timeout: 180_000 })
  assert.equal(r.status, 0, r.stderr)
})
