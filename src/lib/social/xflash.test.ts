import test from 'node:test'
import assert from 'node:assert/strict'
import {
  brokeRecently, confirmedAt, FLASH_HARD_CAP_MIN, earlierCoverage, firstReportAt, flashMaxAgeMin, flashVerdict, FLASH_MAX_AGE_MIN_DEFAULT, isFlashStory, isFollowUp,
  isFollowUpHeadline, minutesSinceBreak, sameEventLoose,
} from './xflash'

const NOW = Date.parse('2026-12-18T12:00:00Z')
const ago = (min: number) => new Date(NOW - min * 60_000).toISOString()

test('X_FLASH_MAX_AGE_MIN: default 60, 15-180, anything else falls back', () => {
  assert.equal(flashMaxAgeMin(undefined), FLASH_MAX_AGE_MIN_DEFAULT)
  assert.equal(flashMaxAgeMin(''), 60)
  assert.equal(flashMaxAgeMin('30'), 30)
  assert.equal(flashMaxAgeMin('5'), 60)
  assert.equal(flashMaxAgeMin('999'), 60)
  assert.equal(flashMaxAgeMin('abc'), 60)
})

test('the clock starts at the FIRST report, not the newest one', () => {
  // An old event with one fresh report: newest is 5 min old, but the story broke 3 hours ago.
  const times = [ago(180), ago(5)]
  assert.equal(firstReportAt(times, NOW), NOW - 180 * 60_000)
  assert.equal(Math.round(minutesSinceBreak(times, NOW)!), 180)
  assert.equal(brokeRecently(times, NOW, 60), false)
  assert.equal(brokeRecently([ago(25), ago(10)], NOW, 60), true)
})

test('reports without a time, or dated in the future, do not make a story new', () => {
  assert.equal(firstReportAt([null, undefined, 'not a date'], NOW), null)
  assert.equal(brokeRecently([null], NOW), false)
  // 3 hours "in the future" is a clock error and is ignored; the real report is 2 hours old.
  assert.equal(brokeRecently([new Date(NOW + 3 * 3_600_000).toISOString(), ago(120)], NOW, 60), false)
})

test('follow-ups of older events are recognised (real headlines and alert lines from 14-18 Dec 2026)', () => {
  for (const t of [
    'Chinakuri coal mine in Asansol, West Bengal, entered its fifth day of rescue operations',
    'Bengal mine blast: As rescue operation enters 3rd day, 18 bodies recovered',
    'Death toll from India coal mine explosion rises to 42',
    'Chinakuri coal mine blast: third accused arrested',
    'A day after the Chandigarh shooting, police name the suspects',
    'Asansol rescue operations continue as workers remain trapped',
    'Air India crash: probe report to be submitted in sealed cover',
    'Kolkata fire: what we know so far',
  ]) assert.ok(isFollowUpHeadline(t), t)
})

test('first reports are not follow-ups', () => {
  for (const t of [
    'Congress leader Kamal Kishore shot dead outside party office in Chandigarh',
    'Explosion on Amritsar Tarn Taran Road, several shops collapse',
    'Jharkhand minister Deepak Birua dies at Mumbai hospital',
    'Elephant kills four coffee plantation workers in Karnataka’s Kodagu',
    'Singapore-flagged tanker hit in Strait of Hormuz; all 15 Indian seafarers safe',
    'Supreme Court refuses to interfere with Sambhal survey order',
  ]) assert.ok(!isFollowUpHeadline(t), t)
})

test('a story is a follow-up when its lead or most of its headlines are', () => {
  assert.equal(isFollowUp(['Death toll in Asansol mine blast rises to 22', 'Asansol mine: 22 bodies found']), true)
  assert.equal(isFollowUp(['Blast at Asansol coal mine', 'Asansol mine: toll rises to 22', 'Coal mine explosion in Bengal']), false)
  assert.equal(isFollowUp([]), false)
})

test('the same event is matched loosely: three shared words, or two shared names', () => {
  assert.ok(sameEventLoose('India and EU sign free trade agreement', 'India, European Union reach free trade agreement on tariffs'))
  assert.ok(sameEventLoose('Police name suspects in Chandigarh killing of Kamal Kishore', 'Congress leader Kamal Kishore shot dead in Chandigarh'))
  assert.ok(sameEventLoose('Australian expert Arnold Dix joins Asansol rescue at Chinakuri', 'Blast at Chinakuri mine in Asansol traps workers'))
  // Different events in the same place or about the same person do not match.
  assert.ok(!sameEventLoose('Fire in Kolkata building kills one', 'Kolkata Metro services hit by power cut'))
  assert.ok(!sameEventLoose('Trump vetoes Epstein files bill', 'Trump announces new tariffs on Chinese goods'))
})

test('earlier coverage counts only inside its window', () => {
  const earlier = [{ titles: ['Blast at Chinakuri coal mine in Asansol, 7 bodies recovered'], at: ago(60 * 48) }]
  const titles = ['Asansol: Chinakuri mine blast accused held']
  assert.ok(earlierCoverage(titles, earlier, NOW, 72))
  assert.equal(earlierCoverage(titles, earlier, NOW, 24), null)
  assert.equal(earlierCoverage(titles, [{ titles: earlier[0].titles, at: 'garbage' }], NOW), null)
})

test('flashVerdict: fresh, new event -> flash', () => {
  const v = flashVerdict({ titles: ['Congress leader shot dead outside party office in Chandigarh'], times: [ago(18), ago(9)] }, [], NOW)
  assert.deepEqual(v, { flash: true, ageMin: 18 })
})

test('flashVerdict: an old story with a fresh report is not a flash', () => {
  const v = flashVerdict({ titles: ['Bengal coal mine blast: 18 bodies identified'], times: [ago(200), ago(4)] }, [], NOW)
  assert.equal(v.flash, false)
  assert.match((v as { reason: string }).reason, /first reported 200 min ago/)
})

test('flashVerdict: a follow-up headline is not a flash even when fresh', () => {
  const v = flashVerdict({ titles: ['Asansol mine rescue enters fifth day'], times: [ago(10)] }, [], NOW)
  assert.deepEqual(v, { flash: false, reason: 'a follow-up of an earlier event' })
})

test('flashVerdict: the same event as yesterday’s alert is not a flash (India-EU deal alerted on 16 and 17 Dec 2026)', () => {
  const earlier = [{ titles: ['India, EU sign free trade agreement; Modi calls it a golden chapter'], at: ago(20 * 60) }]
  const v = flashVerdict({ titles: ['India and EU reach free trade agreement on tariff concessions'], times: [ago(12)] }, earlier, NOW)
  assert.equal(v.flash, false)
  assert.match((v as { reason: string }).reason, /already covered/)
})

test('flashVerdict: no report time -> not claimed as new', () => {
  assert.equal(flashVerdict({ titles: ['Earthquake hits Delhi'], times: [null] }, [], NOW).flash, false)
})

test('isFlashStory: the schedule’s quick check for an article', () => {
  assert.equal(isFlashStory(['Earthquake jolts Delhi-NCR'], [ago(20)], NOW), true)
  assert.equal(isFlashStory(['Earthquake jolts Delhi-NCR'], [ago(90)], NOW), false)
  assert.equal(isFlashStory(['Delhi quake: day after, cracks found in buildings'], [ago(20)], NOW), false)
})

test('confirmedAt: the second source’s earliest report, one entry per source', () => {
  const at = confirmedAt([ago(97), ago(90), ago(5)], ['bbc', 'bbc', 'reuters'], NOW)
  assert.equal(Math.round((NOW - at!) / 60_000), 5)
  assert.equal(Math.round((NOW - confirmedAt([ago(40)], ['bbc'], NOW)!) / 60_000), 40)
  assert.equal(Math.round((NOW - confirmedAt([ago(97), ago(5)], undefined, NOW)!) / 60_000), 97)
})

test('flashVerdict: the clock starts at the second source (Italy shipwreck, 18 Dec 2026: second source 97 min after the first)', () => {
  const titles = ['At least 15 people, eight women and seven children, die as boat capsizes off Italy']
  const v = flashVerdict({ titles, times: [ago(97), ago(4)], sources: ['bbc', 'Reuters'] }, [], NOW)
  assert.equal(v.flash, true)
  // Without sources the old rule holds: clock from the first report.
  assert.equal(flashVerdict({ titles, times: [ago(97), ago(4)] }, [], NOW).flash, false)
})

test('flashVerdict: confirmed long ago is not a flash, and nothing goes out 3 hours after the first report', () => {
  const titles = ['Classroom floor caves in mid-lesson at Madhya Pradesh school']
  const late = flashVerdict({ titles, times: [ago(150), ago(80)], sources: ['ndtv', 'the-hindu'] }, [], NOW)
  assert.equal(late.flash, false)
  assert.match((late as { reason: string }).reason, /second source 80 min ago/)
  const old = flashVerdict({ titles, times: [ago(200), ago(3)], sources: ['ndtv', 'the-hindu'] }, [], NOW)
  assert.equal(old.flash, false)
  assert.match((old as { reason: string }).reason, /first reported 200 min ago \(limit 180 min\)/)
  assert.equal(FLASH_HARD_CAP_MIN, 180)
})

test('isFlashStory: with sources the clock starts at the second publisher', () => {
  assert.equal(isFlashStory(['Earthquake jolts Delhi-NCR'], [ago(90), ago(20)], NOW, 60, ['ndtv', 'bbc']), true)
  assert.equal(isFlashStory(['Earthquake jolts Delhi-NCR'], [ago(90), ago(80)], NOW, 60, ['ndtv', 'ndtv']), false)
})
