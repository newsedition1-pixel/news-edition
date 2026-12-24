import test from 'node:test'
import assert from 'node:assert/strict'
import { computeTuning, newsroomShortMax, parseTuning, speakerBoost, speakerOf, videoKind, SHORT_MAX_LONG_S, SHORT_MAX_TIGHT_S, type TunerVideo } from './tuning'

const NOW = new Date('2026-12-25T00:00:00Z')
const at = (hAgo: number) => new Date(NOW.getTime() - hAgo * 3_600_000).toISOString()
const v = (id: string, title: string, views: number, durationS: number, hAgo = 24): TunerVideo => ({ id, title, publishedAt: at(hAgo), views, durationS })

test('videoKind and speakerOf: statement cards, newsroom Shorts, Reel Shorts and long videos', () => {
  assert.equal(videoKind({ title: 'इमरान मसूद: “मैं वफादार सिपाही हूं” #Shorts', durationS: 7 }), 'statement')
  assert.equal(videoKind({ title: 'कुम्भ-2027 के लिए तैयारी तेज़ क्यों हुई? #Shorts', durationS: 49 }), 'newsroom-short')
  assert.equal(videoKind({ title: 'कुम्भ की तैयारी तेज़ #Shorts', durationS: 22 }), 'newsroom-short')
  assert.equal(videoKind({ title: 'Khan Market stays among costliest streets | NewsEdition', durationS: 15 }), 'reel-short')
  assert.equal(videoKind({ title: 'ओलंपिक के बाद संघर्ष | NewsEdition', durationS: 137 }), 'long')
  assert.equal(speakerOf('योगी आदित्यनाथ: “काम बोलता है” #Shorts'), 'योगी आदित्यनाथ')
  assert.equal(speakerOf('Why in the news: India-EU FTA signed'), null)
})

test('computeTuning: boosts leaders who beat the typical statement Short, tightens newsroom Shorts that lag', () => {
  const vids = [
    v('a1', 'इमरान मसूद: “एक” #Shorts', 1049, 7), v('a2', 'इमरान मसूद: “दो” #Shorts', 665, 7),
    v('b1', 'मदन राठौर: “एक” #Shorts', 100, 7), v('b2', 'मदन राठौर: “दो” #Shorts', 120, 7),
    v('c1', 'जॉन ब्रिटास: “एक” #Shorts', 20, 7), v('c2', 'जॉन ब्रिटास: “दो” #Shorts', 10, 7),
    v('n1', 'कुम्भ की तैयारी #Shorts', 2, 49), v('n2', 'बारिश का अलर्ट #Shorts', 9, 62),
    v('r1', 'Khan Market | NewsEdition', 5, 15),
    v('fresh', 'मोदी: “नया” #Shorts', 0, 7, 2), // under 12 hours: left out
    v('old', 'पुराना: “बयान” #Shorts', 5000, 7, 24 * 20), // older than 14 days: left out
  ]
  const t = computeTuning(vids, NOW)
  assert.equal(t.videos, 9)
  assert.equal(t.medians.statement, 110)
  assert.equal(t.newsroomShortMaxS, SHORT_MAX_TIGHT_S)
  const imran = t.speakers.find((s) => s.name === 'इमरान मसूद')
  assert.ok(imran && imran.boost > 0 && imran.boost <= 20)
  assert.equal(t.speakers.find((s) => s.name === 'जॉन ब्रिटास')?.boost, -5)
  assert.equal(t.best?.id, 'a1')
  assert.ok(t.report.length >= 5)
})

test('computeTuning: newsroom Shorts go back to the long limit once they reach half a statement Short', () => {
  const vids = [v('s1', 'क: “एक” #Shorts', 100, 7), v('s2', 'ख: “दो” #Shorts', 100, 7), v('n1', 'खबर #Shorts', 60, 25), v('n2', 'खबर दो #Shorts', 70, 24)]
  assert.equal(computeTuning(vids, NOW).newsroomShortMaxS, SHORT_MAX_LONG_S)
  assert.equal(computeTuning([], NOW).newsroomShortMaxS, SHORT_MAX_LONG_S)
})

test('speakerBoost, newsroomShortMax and parseTuning stay inside their limits', () => {
  const t = { speakers: [{ name: 'इमरान मसूद', shorts: 2, median: 800, boost: 50 }, { name: 'ब्रिटास', shorts: 2, median: 5, boost: -5 }] }
  assert.equal(speakerBoost('इमरान मसूद ने कहा कि...', t), 20)
  assert.equal(speakerBoost('ब्रिटास बोले', t), -5)
  assert.equal(speakerBoost('कोई और', t), 0)
  assert.equal(speakerBoost('इमरान मसूद', null), 0)
  assert.equal(newsroomShortMax({ newsroomShortMaxS: 5 }), SHORT_MAX_TIGHT_S)
  assert.equal(newsroomShortMax(null), SHORT_MAX_LONG_S)
  assert.equal(parseTuning('not json'), null)
  assert.equal(parseTuning(JSON.stringify(computeTuning([], NOW)))?.newsroomShortMaxS, SHORT_MAX_LONG_S)
})
