import test from 'node:test'
import assert from 'node:assert/strict'
import { isoSeconds, PLAYLISTS } from './yt-tuner.mjs'

test('isoSeconds reads YouTube durations', () => {
  assert.equal(isoSeconds('PT7S'), 7)
  assert.equal(isoSeconds('PT1M2S'), 62)
  assert.equal(isoSeconds('PT2M17S'), 137)
  assert.equal(isoSeconds('PT1H'), 3600)
  assert.equal(isoSeconds(''), 0)
})

test('playlists: statement Shorts and UP stories', () => {
  const [quotes, up] = PLAYLISTS
  assert.ok(quotes.match('योगी आदित्यनाथ: “काम बोलता है” #Shorts'))
  assert.ok(!quotes.match('कुम्भ-2027 के लिए तैयारी तेज़ क्यों हुई? #Shorts'))
  assert.ok(up.match('IMD का अलर्ट: हरियाणा, पंजाब, यूपी में भारी बारिश'))
  assert.ok(!up.match('शेख हसीना बांग्लादेश नहीं लौट रहीं'))
})

import { categoryPlaylists } from './yt-tuner.mjs'

test('IANS category playlists follow each upload\'s category, and IANS_PLAYLISTS=off leaves them out', () => {
  const lists = categoryPlaylists({})
  assert.deepEqual(lists.map((p) => p.title), ['मनोरंजन | NewsEdition', 'खेल | NewsEdition', 'राजनीति | NewsEdition'])
  assert.ok(lists[1].match('x', { cat: 'sports' }))
  assert.ok(!lists[1].match('x', { cat: 'politics' }))
  assert.ok(!lists[2].match('x', { cat: null }))
  assert.equal(categoryPlaylists({ IANS_PLAYLISTS: 'off' }).length, 0)
})
