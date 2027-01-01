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

test('a bulletin as long as the passed sample 6 (4:43) is long enough', async () => {
  const { bulletinReady } = await import('./bulletin.mjs')
  const stories = Array.from({ length: 7 }, (_, i) => ({ id: String(i), kind: i === 6 ? 'brief' : 'clip' }))
  assert.equal(bulletinReady({ seconds: 283 }, stories), '')
  assert.match(bulletinReady({ seconds: 200 }, stories), /200 s/)
  assert.match(bulletinReady({ seconds: 283 }, stories.slice(0, 5)), /only 5 stories/)
})

test('voice credits: the bulletin counts its characters and leaves the other videos theirs until the reset', async () => {
  const { voiceBudget, voiceNeed } = await import('./bulletin.mjs')
  const plan = { intro: 'नमस्कार', rundown: ['a', 'x'], stories: [{ id: 'a', headline: 'एक', script: 'पहली खबर' }, { id: 'b', headline: 'दो', script: 'दूसरी' }] }
  assert.equal(voiceNeed(plan), 'नमस्कार'.length + 'पहली खबर'.length + 'दूसरी'.length + 'एक'.length)
  const now = Date.UTC(2027, 0, 1, 12)
  const reset = (days) => (now + days * 86_400_000) / 1000
  // 68,000 left, 10 days to the reset at 3,000 a day: 30,000 kept, a 2,500-character bulletin fits.
  let b = voiceBudget({ character_limit: 128000, character_count: 60000, next_character_count_reset_unix: reset(10) }, 2500, now, 3000)
  assert.deepEqual(b, { left: 68000, keep: 30000, ok: true })
  // 20,000 left with 10 days to go: the other videos need all of it, so no bulletin.
  b = voiceBudget({ character_limit: 128000, character_count: 108000, next_character_count_reset_unix: reset(10) }, 2500, now, 3000)
  assert.equal(b.ok, false)
  // A reset already passed keeps nothing back.
  b = voiceBudget({ character_limit: 128000, character_count: 125000, next_character_count_reset_unix: reset(-1) }, 2500, now, 3000)
  assert.equal(b.ok, true)
  assert.equal(voiceBudget({}, 10, now, 3000).ok, false)
})

test('the switch: on by default in the workflow, and IANS_BULLETIN=off still stops the run before anything else', async () => {
  const { readFileSync } = await import('node:fs')
  const yml = readFileSync(new URL('../../.github/workflows/ians-auto.yml', import.meta.url), 'utf8')
  assert.match(yml, /IANS_BULLETIN: \$\{\{ vars\.IANS_BULLETIN \|\| 'on' \}\}/)
  const run = (vars) => spawnSync('node', ['ians/bulletin.mjs'], { cwd: new URL('..', import.meta.url).pathname, encoding: 'utf8', timeout: 30_000, env: { PATH: process.env.PATH, HOME: process.env.HOME, ...vars } })
  const off = run({ IANS_BULLETIN: 'off', IANS_AUTO: 'on' })
  assert.equal(off.status, 0)
  assert.match(off.stdout, /off \(repository variable IANS_BULLETIN is not "on"\)/)
  // On, it goes past the switch (and here stops at the next one, as no IANS_AUTO is set in a test).
  const on = run({ IANS_BULLETIN: 'on' })
  assert.doesNotMatch(on.stdout, /IANS_BULLETIN is not "on"/)
  assert.match(on.stdout, /IANS_AUTO is not "on" or "dry"/)
})
