// node --test pipeline/bulletin.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import { toVoiceBulletin, voiceDisclosure } from './bulletin.mjs'

test('the bulletin without a presenter: anchor parts become voice over headline cards', () => {
  const spec = { lang: 'hi', topic: 'टॉपिक', aiBadge: 'AI एंकर', segments: [
    { id: 'open', role: 'anchor', text: 'a', duration: 5, strap: 'बड़ी बात', anchorVideo: 'x.webm' },
    { id: 'what', role: 'vo', text: 'b', duration: 9, broll: ['port ships'], visual: { kind: 'number', value: '5', label: 'l' } },
    { id: 'close', role: 'anchor', text: 'c', duration: 4 },
  ] }
  toVoiceBulletin(spec, { title: 'शीर्षक' })
  assert.deepEqual(spec.segments.map((s) => s.role), ['vo', 'vo', 'vo'])
  assert.equal(spec.segments[0].anchorVideo, undefined)
  assert.deepEqual(spec.segments[0].visual, { kind: 'headline', kicker: 'बड़ी ख़बर', title: 'बड़ी बात' })
  assert.deepEqual(spec.segments[0].broll, ['port ships'])
  assert.match(spec.segments[2].visual.title, /newsedition\.in/)
  assert.equal(spec.segments[1].visual.kind, 'number')
  assert.equal(spec.aiBadge, 'AI आवाज़')
  assert.equal(spec.voiceOnly, true)
})

test('the upload words say the voice is AI, not the presenter', () => {
  const w = { youtube: { description: 'News. The presenter in this video is AI-generated. More.' }, caption: 'The presenter in this video is AI-generated.', shorts: [{ youtube: { description: 'The presenter in this video is AI-generated.' }, caption: 'x' }] }
  voiceDisclosure(w, 'en')
  assert.equal(w.youtube.description, 'News. The voice in this video is AI-generated. More.')
  assert.equal(w.shorts[0].youtube.description, 'The voice in this video is AI-generated.')
  assert.doesNotMatch(JSON.stringify(w), /presenter/)
})
