import test from 'node:test'
import assert from 'node:assert/strict'
import {
  ALERT_HOURLY_CAP_DEFAULT, isFocusCountry, alertHourlyCap, budgetAllows, deathCount, quakeMagnitude, sensitiveReason, viralMinScore, viralScore, VIRAL_MIN_SCORE_DEFAULT,
  VIRAL_TOP_SCORE,
} from './xviral'

const NOW = Date.parse('2026-12-18T12:00:00Z')
const ago = (min: number) => new Date(NOW - min * 60_000).toISOString()
/** Two sources, the first 20 min ago: the usual shape of an alert, so the headline decides. */
const score = (title: string, extra: Partial<Parameters<typeof viralScore>[0]> = {}) =>
  viralScore({ titles: [title], publisherCount: 2, times: [ago(20), ago(12)], now: NOW, ...extra }).score

test('settings: X_VIRAL_MIN_SCORE 0-100 (default 45), X_ALERT_HOURLY_CAP 1-10 (default 3)', () => {
  assert.equal(viralMinScore(undefined), VIRAL_MIN_SCORE_DEFAULT)
  assert.equal(viralMinScore('60'), 60)
  assert.equal(viralMinScore('101'), VIRAL_MIN_SCORE_DEFAULT)
  assert.equal(viralMinScore('x'), VIRAL_MIN_SCORE_DEFAULT)
  assert.equal(alertHourlyCap(undefined), ALERT_HOURLY_CAP_DEFAULT)
  assert.equal(alertHourlyCap('5'), 5)
  assert.equal(alertHourlyCap('0'), ALERT_HOURLY_CAP_DEFAULT)
  assert.equal(alertHourlyCap('11'), ALERT_HOURLY_CAP_DEFAULT)
})

test('death counts are read from numbers and number words', () => {
  assert.equal(deathCount('Asansol coal mine explosion has killed 18 people'), 18)
  assert.equal(deathCount('Four people were killed in an elephant attack'), 4)
  assert.equal(deathCount('Death toll from coal mine explosion rises to 42'), 42)
  assert.equal(deathCount('Elephant kills four plantation workers'), 4)
  assert.equal(deathCount('Minister dies at Mumbai hospital'), 0)
  assert.equal(deathCount('Sensex falls 900 points'), 0)
})

test('big stories that spread score at or above the bar (alert lines of 14-18 Dec 2026)', () => {
  for (const t of [
    'Asansol coal mine explosion in West Bengal has killed 18 people, with identification of recovered bodies ongoing.',
    'Jharkhand minister Deepak Birua has died at a Mumbai hospital.',
    'Congress leader Kamal Kishore was shot dead in Chandigarh.',
    'A Singapore-flagged oil tanker with 15 Indian seafarers on board was hit by a projectile in the Strait of Hormuz.',
  ]) assert.ok(score(t) >= VIRAL_MIN_SCORE_DEFAULT, `${score(t)} ${t}`)
})

test('small, process and war-of-words stories score under the bar', () => {
  for (const t of [
    'A TCS employee in Bengaluru was assaulted with a rod and stone in a road rage incident.',
    'Attappady hospital in Keralam reports the death of a stillborn baby.',
    'Chennai: Union Minister JP Nadda called Congress leader Rahul Gandhi a ‘naive child’ for his comment describing India as a ‘dead economy’.',
    'West Bengal government is reviewing the security threat assessment for Abhishek Banerjee.',
    'Doral Declaration highlights India’s priorities on food security and energy, says the Ministry of External Affairs.',
    'Microsoft and Amazon have joined a voluntary AI safety pact.',
    'Barcelona team bus was attacked by Zaragoza fans ahead of a match in Spain.',
    'India and Belgium elevate ties to a strategic partnership, sign pacts on mobility and counter-terrorism.',
  ]) assert.ok(score(t) < VIRAL_MIN_SCORE_DEFAULT, `${score(t)} ${t}`)
})

test('more sources, faster pick-up and an official BREAKING mark raise the score', () => {
  const t = 'Four people were killed in an elephant attack in Kodagu, Karnataka.'
  const base = score(t)
  const wide = viralScore({ titles: [t], publisherCount: 4, times: [ago(10), ago(8), ago(6), ago(3)], now: NOW, officialMark: true })
  assert.ok(wide.score >= base + 20, `${wide.score} vs ${base}`)
  assert.ok(wide.reasons.some((r) => /within 20 min/.test(r)))
  assert.ok(wide.reasons.some((r) => /marked breaking/.test(r)))
  assert.ok(wide.score >= VIRAL_MIN_SCORE_DEFAULT)
})

test('the score stays within 0-100 and explains itself', () => {
  const huge = viralScore({
    titles: ['Earthquake kills 300 in Delhi, PM Modi calls emergency meeting; Haryana also hit'],
    publisherCount: 9,
    times: [ago(5), ago(4), ago(3), ago(2)],
    now: NOW,
    officialMark: true,
  })
  assert.ok(huge.score <= 100 && huge.score >= VIRAL_TOP_SCORE)
  assert.ok(huge.reasons.length >= 4)
  assert.ok(score('Microsoft joins AI safety pact, reviews plans') >= 0)
})

test('sensitive subjects are alerted with care; only religious groups cast as attackers or victims are held (owner 18 Dec 2026)', () => {
  assert.equal(sensitiveReason('Supreme Court refuses to interfere with Sambhal Shahi Jama Masjid survey order'), null)
  assert.equal(sensitiveReason('Woman gang-raped in moving bus in Delhi'), null)
  assert.equal(sensitiveReason('Minor girl kidnapped and murdered in Rohtak'), null)
  assert.equal(sensitiveReason('Student ends his life in Kota hostel'), null)
  assert.equal(sensitiveReason('Muslim man lynched by mob in Jharkhand'), 'religious groups named as attackers or victims')
  assert.equal(sensitiveReason('Congress leader shot dead in Chandigarh'), null)
  assert.equal(sensitiveReason('Earthquake of magnitude 6 hits Afghanistan, tremors in Delhi'), null)
})

test('budget: the daily cap and the hourly cap always hold', () => {
  const b = { sentToday: 0, sentLastHour: 0, dailyCap: 15, hourlyCap: 3, istHour: 20, score: 90 }
  assert.deepEqual(budgetAllows(b), { ok: true })
  assert.equal(budgetAllows({ ...b, sentToday: 15 }).ok, false)
  assert.equal(budgetAllows({ ...b, sentLastHour: 3 }).ok, false)
})

test('budget: before 5 PM IST a third of the day is kept for the evening, unless the story is top', () => {
  // 15 a day: 5 kept, so 10 may go out before 5 PM.
  const day = { sentLastHour: 0, dailyCap: 15, hourlyCap: 3, istHour: 14, score: 55 }
  assert.equal(budgetAllows({ ...day, sentToday: 9 }).ok, true)
  const kept = budgetAllows({ ...day, sentToday: 10 })
  assert.equal(kept.ok, false)
  assert.match((kept as { reason: string }).reason, /kept for the evening/)
  assert.equal(budgetAllows({ ...day, sentToday: 10, score: VIRAL_TOP_SCORE }).ok, true)
  // In the evening the reserve is open.
  assert.equal(budgetAllows({ ...day, sentToday: 10, istHour: 18 }).ok, true)
})

test('earthquake magnitude is read in its usual spellings', () => {
  assert.equal(quakeMagnitude("Earthquake of magnitude 7.2 strikes Japan's Hokkaido"), 7.2)
  assert.equal(quakeMagnitude('7.1-magnitude quake jolts Taiwan'), 7.1)
  assert.equal(quakeMagnitude('M6.4 earthquake hits Nepal, tremors felt in Delhi'), 6.4)
  assert.equal(quakeMagnitude('Magnitude 5 rating for the new phone'), 0)
  assert.equal(quakeMagnitude('Quake hits Assam'), 0)
})

test('a magnitude 7 quake or a tsunami is big news before any toll is known (Hokkaido, 18 Dec 2026, scored 30 and 38 and was missed)', () => {
  const hokkaido = "Earthquake of magnitude 7.2 strikes Japan's Hokkaido"
  // As the logs saw it: two sources, about half an hour after the first report.
  const s = viralScore({ titles: [hokkaido], publisherCount: 2, times: [ago(32), ago(20)], now: NOW })
  assert.ok(s.score >= VIRAL_MIN_SCORE_DEFAULT, `${s.score} ${s.reasons.join(', ')}`)
  assert.ok(s.reasons.some((r) => /magnitude 7.2 quake/.test(r)))
  assert.ok(score('Tsunami warning issued after strong quake off Indonesia') >= VIRAL_MIN_SCORE_DEFAULT)
  assert.ok(score('Magnitude 6.3 earthquake jolts Nepal, tremors felt in Bihar') >= VIRAL_MIN_SCORE_DEFAULT)
  // A small quake far away still does not pass.
  assert.ok(score('Magnitude 4.1 earthquake hits Chile') < VIRAL_MIN_SCORE_DEFAULT)
})

test('the bar is 35 since 18 Dec 2026: two-source stories like these now pass, small ones still do not', () => {
  assert.equal(VIRAL_MIN_SCORE_DEFAULT, 35)
  for (const t of [
    'Four people were killed in an elephant attack in Kodagu, Karnataka.',
    'US President Donald Trump has vetoed legislation aimed at making more Justice Department records on Jeffrey Epstein public.',
    'India and the European Union have reached a free trade agreement.',
  ]) assert.ok(score(t) >= 35, `${score(t)} ${t}`)
  for (const t of ['A TCS employee in Bengaluru was assaulted with a rod and stone in a road rage incident.', 'Microsoft and Amazon have joined a voluntary AI safety pact.'])
    assert.ok(score(t) < 35, `${score(t)} ${t}`)
})

test('focus countries (owner 18 Dec 2026, X only): Pakistan, USA, Russia, Japan, China get +10 and no "foreign, small" penalty', () => {
  const now = Date.parse('2026-12-18T12:00:00Z')
  const at = new Date(now - 10 * 60_000).toISOString()
  const japan = viralScore({ titles: ['Power outage hits Osaka for hours'], publisherCount: 1, times: [at], now })
  assert.ok(japan.reasons.includes('focus country +10'))
  assert.ok(!japan.reasons.some((r) => r.startsWith('foreign, small')))
  const chile = viralScore({ titles: ['Power outage hits Santiago for hours'], publisherCount: 1, times: [at], now })
  assert.equal(japan.score - chile.score, 20)
  assert.ok(isFocusCountry('US strikes vessel in Caribbean'))
  assert.ok(isFocusCountry('Pakistan army says militants killed in Waziristan'))
  assert.ok(!isFocusCountry('Tell us what you think'))
  assert.ok(!isFocusCountry('Floods hit Kerala'))
})

test('the election lane drops the war-of-words and process penalties (a leader statement is the news there)', () => {
  const now = Date.parse('2027-02-10T10:00:00Z')
  const input = { titles: ['Akhilesh Yadav slams Yogi Adityanath, calls BJP a party of lies'], publisherCount: 1, times: [new Date(now - 10 * 60_000).toISOString()], now }
  const plain = viralScore(input)
  const lane = viralScore({ ...input, electionLane: true })
  assert.ok(plain.reasons.some((r) => /war of words/.test(r)))
  assert.ok(!lane.reasons.some((r) => /war of words/.test(r)))
  assert.equal(lane.score, plain.score + 12)
})
