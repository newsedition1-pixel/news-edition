// node --test pipeline/aipictures.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import { addAiPictures, plan, sceneOf, sensitiveStory } from './aipictures.mjs'

const segs = () => [
  { id: 'open', role: 'vo', duration: 12, broll: ['cricket stadium', 'trophy'], strap: 'Trophy row', clips: [{ src: 'broll/1.mp4', duration: 10 }] },
  { id: 'what', role: 'vo', duration: 34, broll: ['team celebration'] },
  { id: 'none', role: 'vo', duration: 9 },
]

test('one picture per part, two for a long part, never more than the cap', () => {
  assert.deepEqual(plan(segs()).map((p) => [p.seg.id, p.n]), [['open', 1], ['what', 2], ['none', 0]].filter(([, n]) => n))
  assert.equal(plan(segs(), 1).length, 1)
  assert.equal(sceneOf(segs()[0]), 'cricket stadium, trophy (Trophy row)')
})

test('pictures replace the stock clips and carry the AI label', async () => {
  process.env.NEWSROOM_AI_PICTURES = '1'
  const spec = { segments: segs() }
  const asked = []
  const line = await addAiPictures(spec, { illustrate: async (scene) => { asked.push(scene); return `data:image/jpeg;base64,${Buffer.from('x').toString('base64')}` }, context: 'Asia Cup' })
  assert.equal(asked.length, 3)
  assert.deepEqual(spec.segments[0].clips.map((c) => [c.image, c.label]), [[true, 'AI illustration']])
  assert.equal(spec.segments[1].clips.length, 2)
  assert.match(line, /AI illustrations/)
})

test('no pictures for sensitive stories or with the switch off', async () => {
  assert.equal(sensitiveStory('सूरत में हादसा, 5 की मौत'), true)
  process.env.NEWSROOM_AI_PICTURES = '1'
  const spec = { segments: segs() }
  assert.equal(await addAiPictures(spec, { illustrate: async () => { throw new Error('should not draw') }, context: 'Man killed in accident' }), '')
  assert.deepEqual(spec.segments[0].clips, [])
  delete process.env.NEWSROOM_AI_PICTURES
  assert.equal(await addAiPictures(spec, { illustrate: async () => { throw new Error('should not draw') } }), '')
})
