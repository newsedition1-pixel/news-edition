import test from 'node:test'
import assert from 'node:assert/strict'
import { momentOf, spoiledClips } from './spoiled.mjs'

const shown = [{ clip: 0, start: 5, end: 11.8 }, { clip: 1, start: 11.8, end: 26.8 }, { clip: 2, start: 26.8, end: 44.5 }]
const ours = ['1/3 संजय निषाद: “हर विधानसभा मेरे संगठन के लोग खड़े हैं”', '3/3 नेहा बोरा: छात्रों की मांगों के “समर्थन में आएं”', 'हम छात्रों की मांग लेकर आए हैं']

test('the clip with another story\'s headline in its picture is left out of the next version (9:30 PM, 2 Jan 2027)', () => {
  const q = {
    reasons: [
      { code: 'quote', what: "The quoted words 'समर्थन में आएं' are not spoken in the video. (caption, story 3)" },
      { code: 'picture', what: "The Neha Bora footage carries an unrelated headline about an SP MP's remarks on the Iran attack. (0:28–0:43)" },
    ],
    fixes: { captions: [{ at: '0:08', text: '1/3 संजय निषाद: “हर विधानसभा मेरे संगठन के लोग खड़े हैं”', right: '' }, { at: '0:28', text: 'ईरान पर हमले को लेकर सपा सांसद का बड़ा बयान, बोले-मासूमों को निशाना बनाना दुर्भाग्यपूर्ण', right: '' }] },
  }
  assert.deepEqual(spoiledClips(q, shown, ours), [2])
  // The strange headline alone is enough, and our own wrong words blame nobody.
  assert.deepEqual(spoiledClips({ reasons: [q.reasons[0]], fixes: q.fixes }, shown, ours), [2])
  assert.deepEqual(spoiledClips({ reasons: [q.reasons[0]], fixes: { captions: [q.fixes.captions[0]] } }, shown, ours), [])
})

test('faults without a moment, over several clips, or small ones blame no clip', () => {
  assert.deepEqual(spoiledClips({ reasons: [{ code: 'picture', what: 'The picture is dark.' }] }, shown), [])
  assert.deepEqual(spoiledClips({ reasons: [{ code: 'picture', what: 'Blur on all sides. (0:05–0:44)' }] }, shown), [])
  assert.deepEqual(spoiledClips({ reasons: [{ code: 'picture', small: true, what: 'x (0:30)' }] }, shown), [])
  assert.deepEqual(spoiledClips({ reasons: [{ code: 'fact', what: 'Wrong number. (0:30)' }] }, shown), [])
  assert.deepEqual(spoiledClips({ reasons: [{ code: 'picture', what: 'x (0:30)' }] }, []), [])
  assert.deepEqual(spoiledClips(null, shown), [])
})

test('moments', () => {
  assert.deepEqual(momentOf('x (0:28–0:43)'), [28, 43])
  assert.deepEqual(momentOf('x (1:02)'), [62, 62])
  assert.deepEqual(momentOf('0:29'), [29, 29])
  assert.equal(momentOf('x (story 3)'), null)
})
