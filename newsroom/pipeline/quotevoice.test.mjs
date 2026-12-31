import test from 'node:test'
import assert from 'node:assert/strict'
import { voiceOn, voiceText } from './quotevoice.mjs'

test('the narrator names the speaker, then reads the exact words', () => {
  assert.equal(voiceText({ name: 'अखिलेश यादव', quote: '“भाजपा जाने वाली है”' }), 'अखिलेश यादव का बयान। भाजपा जाने वाली है')
  assert.equal(voiceText({ name: '', quote: 'x' }), '')
})

test('off without a key or when switched off', () => {
  assert.equal(voiceOn({ ELEVENLABS_API_KEY: 'k' }), true)
  assert.equal(voiceOn({ ELEVENLABS_API_KEY: 'k', QUOTE_CARDS_YT_VOICE: 'off' }), false)
  assert.equal(voiceOn({}), false)
})
