// node --test pipeline/visuals.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import { addPibPhotos, match, sameStory } from './pib.mjs'
import { addAiScenes, sensitiveStory } from './aiscenes.mjs'

test('a PIB release is used only when it clearly tells the same story', () => {
  const pib = 'रक्षा मंत्री नई दिल्ली में मिस्र के रक्षा मंत्री के साथ द्विपक्षीय वार्ता करेंगे'
  assert.equal(sameStory(match('रक्षा मंत्री राजनाथ सिंह की मिस्र के रक्षा मंत्री से द्विपक्षीय वार्ता', pib)), true)
  assert.equal(sameStory(match('मिस्र के साथ व्यापार समझौता', pib)), false)
  assert.equal(sameStory(match('Air Force to induct indigenous HTT-40 trainer aircraft', 'IAF to induct indigenous HTT-40 (Ankur) basic trainer aircraft at Tambaram')), true)
  assert.equal(sameStory(match('Canada India trade deal', 'IAF to induct indigenous HTT-40 trainer aircraft')), false)
})

test('PIB photos open the first news parts with their label and credit', () => {
  const spec = { segments: [{ id: 'a', role: 'anchor' }, { id: 'v1', role: 'vo', clips: [{ src: 'broll/1.mp4', duration: 8 }] }, { id: 'v2', role: 'vo' }] }
  const line = addPibPhotos(spec, [{ src: 'pib/1-0.jpg', release: 'https://pib.gov.in/PressReleasePage.aspx?PRID=1' }])
  assert.deepEqual(spec.segments[1].clips[0], { src: 'pib/1-0.jpg', duration: 6, image: true, label: 'Photo: PIB' })
  assert.equal(spec.segments[1].clips.length, 2)
  assert.equal(spec.segments[2].clips, undefined)
  assert.match(line, /Press Information Bureau/)
  assert.equal(addPibPhotos(spec, []), '')
})

test('sensitive stories are recognised in English and Hindi', () => {
  assert.equal(sensitiveStory('सूरत में हादसा, 5 की मौत'), true)
  assert.equal(sensitiveStory('Man killed in road accident'), true)
  assert.equal(sensitiveStory('Budget 2027: new tax slabs'), false)
  assert.equal(sensitiveStory('Firefox gets an update'), false)
})

test('AI scenes stay off without the switch and the key', async () => {
  delete process.env.GEMINI_API_KEY
  process.env.NEWSROOM_AI_SCENES = '2'
  const spec = { segments: [{ id: 'v1', role: 'vo', broll: ['port'] }, { id: 'v2', role: 'vo', broll: ['ships'] }] }
  assert.equal(await addAiScenes(spec, { topic: 'trade' }), '')
  assert.equal(spec.segments[1].clips, undefined)
})
