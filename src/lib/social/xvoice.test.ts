import { test } from 'node:test'
import assert from 'node:assert/strict'
import { MIN_READING_MATCH, REALTIME_TTS_DEFAULT, isRealtimeModel, pcmToWav, readingMatch, realtimeVoice, spokenWords, ttsModel } from './xvoice'

test('an empty or retired speech model setting gives the realtime replacement', () => {
  for (const s of [undefined, '', 'gpt-4o-mini-tts', 'gpt-4o-mini-tts-2025-12-15', 'tts-1', 'TTS-1-HD']) assert.equal(ttsModel(s), REALTIME_TTS_DEFAULT)
  assert.equal(ttsModel('gpt-realtime-2.1'), 'gpt-realtime-2.1')
  assert.ok(isRealtimeModel(REALTIME_TTS_DEFAULT))
  assert.ok(!isRealtimeModel('some-future-tts'))
})

test('a voice realtime models lack (the old onyx) becomes cedar', () => {
  assert.equal(realtimeVoice(undefined), 'cedar')
  assert.equal(realtimeVoice('onyx'), 'cedar')
  assert.equal(realtimeVoice('Marin'), 'marin')
})

test('the WAV header describes 24 kHz 16-bit mono PCM', () => {
  const wav = pcmToWav(new Uint8Array(4800))
  const v = new DataView(wav.buffer)
  assert.equal(new TextDecoder().decode(wav.slice(0, 4)), 'RIFF')
  assert.equal(new TextDecoder().decode(wav.slice(8, 12)), 'WAVE')
  assert.equal(v.getUint32(24, true), 24000)
  assert.equal(v.getUint16(34, true), 16)
  assert.equal(v.getUint32(40, true), 4800)
  assert.equal(wav.byteLength, 4844)
})

test('the reading check passes a word-for-word reading and stops an answer or a skipped line', () => {
  const text = 'उत्तर प्रदेश में आज बारिश हुई। मौसम विभाग ने चेतावनी दी। स्कूल दो दिन बंद रहेंगे।'
  assert.deepEqual(spokenWords('आज बारिश हुई।'), ['आज', 'बारिश', 'हुई'])
  assert.equal(readingMatch(text, text), 1)
  assert.ok(readingMatch(text, 'उत्तर प्रदेश में आज बारिश हुई, मौसम विभाग ने चेतावनी दी. स्कूल दो दिन बंद रहेंगे') >= MIN_READING_MATCH)
  assert.ok(readingMatch(text, 'उत्तर प्रदेश में आज बारिश हुई।') < MIN_READING_MATCH)
  assert.ok(readingMatch(text, 'ज़रूर, मैं आपकी मदद कर सकता हूँ। आप क्या जानना चाहते हैं?') < MIN_READING_MATCH)
  assert.equal(readingMatch(text, ''), 0)
})
