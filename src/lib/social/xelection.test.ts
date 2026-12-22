import test from 'node:test'
import assert from 'node:assert/strict'
import {
  ELECTION_DAILY_CAP_DEFAULT, ELECTION_HOURLY_CAP_DEFAULT, alertLanguageOf, electionBudgetAllows, electionCandidates, electionDailyCap, electionHourlyCap,
  groupCaps, hasAttribution, hasAttributionHi, hindiElectionsOn, isElectionUpdate, isStatementStory, isStateElectionText, stateGroupOf,
} from './xelection'
import type { Story } from '../news/cluster'

test('the five states with an election word are election stories', () => {
  assert.ok(isStateElectionText('SP releases first list of 40 candidates for Uttar Pradesh assembly polls'))
  assert.ok(isStateElectionText('BJP wins Goa as counting ends'))
  assert.ok(isStateElectionText('Election Commission announces poll dates for Punjab, Uttarakhand'))
  assert.ok(isStateElectionText('Violence at a polling booth in Imphal, two injured'))
  assert.ok(isStateElectionText('Akhilesh Yadav joins hands with RLD for UP elections'))
  assert.ok(isStateElectionText('EC to announce schedule for elections in five states today'))
  assert.ok(isStateElectionText('उत्तर प्रदेश विधानसभा चुनाव: सपा ने जारी की पहली सूची'))
})

test('a state story without an election, or an election elsewhere, is not', () => {
  assert.ok(!isStateElectionText('Flash floods hit Uttarakhand, 5 dead'))
  assert.ok(!isStateElectionText('Bihar assembly elections: NDA releases manifesto'))
  assert.ok(!isStateElectionText('Opposition walks out as Lok Sabha debates the bill'))
  // "up" in lower case is a word, not the state.
  assert.ok(!isStateElectionText('Turnout picks up in the Delhi municipal elections'))
  // Pakistan's Punjab.
  assert.ok(!isStateElectionText('Maryam Nawaz says PML-N will sweep Punjab elections in Pakistan'))
  assert.ok(isStateElectionText('Pakistan reacts as UP and Punjab go to the polls'))
})

test('the language: Hindi for the five-state elections, English for everything else, English again when switched off', () => {
  assert.equal(alertLanguageOf('Congress names CM face for Uttarakhand polls', ''), 'hi')
  assert.equal(alertLanguageOf('Earthquake of magnitude 6.1 hits Japan', ''), 'en')
  assert.equal(alertLanguageOf('Congress names CM face for Uttarakhand polls', 'off'), 'en')
  assert.ok(hindiElectionsOn(undefined) && hindiElectionsOn('on') && !hindiElectionsOn(' OFF '))
})

test('an election update needs a word for a fresh turn', () => {
  assert.ok(isElectionUpdate(['BJP leads in 30 seats as counting begins in Goa']))
  assert.ok(isElectionUpdate(['Former minister quits Congress, joins BJP ahead of Punjab polls']))
  assert.ok(!isElectionUpdate(['What the Punjab election means for farmers']))
})

const item = (title: string, minutesAgo: number, now: number, publisherKey = 'the-hindu') => ({
  title, link: 'https://www.thehindu.com/x', summary: '', publishedAt: new Date(now - minutesAgo * 60_000).toISOString(), publisherKey, publisherName: 'The Hindu',
})
const story = (title: string, minutesAgo: number, now: number, extra: Partial<Story> = {}): Story => {
  const lead = item(title, minutesAgo, now)
  return { id: title.toLowerCase(), lead, items: [lead], publishers: [], publisherCount: 1, score: 0, trendMatch: null, isExplainer: false, newestAt: lead.publishedAt, ...extra }
}

test('election candidates: fresh election updates only, the same age rule as the breaking alerts', () => {
  const now = Date.parse('2027-02-10T10:00:00Z')
  const stories = [
    story('BJP releases list of 60 candidates for Uttar Pradesh polls', 10, now),
    story('BJP releases list of 60 candidates for Uttar Pradesh polls, again', 200, now),
    story('Punjab polls: what the manifestos promise', 10, now, { isExplainer: true }),
    story('Uttarakhand flash floods: 5 dead', 10, now),
  ]
  const picked = electionCandidates(stories, now, 1, 2).map((s) => s.lead.title)
  assert.deepEqual(picked, ['BJP releases list of 60 candidates for Uttar Pradesh polls'])
})

test('the lane has its own caps and no evening reserve', () => {
  assert.equal(electionDailyCap(undefined), ELECTION_DAILY_CAP_DEFAULT)
  assert.equal(electionDailyCap('35'), 35)
  assert.equal(electionDailyCap('99'), ELECTION_DAILY_CAP_DEFAULT)
  assert.equal(electionHourlyCap(''), ELECTION_HOURLY_CAP_DEFAULT)
  assert.equal(electionHourlyCap('10'), 10)
  assert.deepEqual(electionBudgetAllows({ sentToday: 3, sentLastHour: 2, dailyCap: 20, hourlyCap: 6 }), { ok: true })
  assert.equal(electionBudgetAllows({ sentToday: 20, sentLastHour: 0, dailyCap: 20, hourlyCap: 6 }).ok, false)
  assert.equal(electionBudgetAllows({ sentToday: 5, sentLastHour: 6, dailyCap: 20, hourlyCap: 6 }).ok, false)
})

test('UP first: the state group of a story, and the 80/15/5 shares of the day', () => {
  assert.equal(stateGroupOf('Akhilesh Yadav attacks Yogi govt ahead of UP polls'), 'up')
  assert.equal(stateGroupOf('Bhagwant Mann says AAP will sweep Punjab assembly elections'), 'uk-pb')
  assert.equal(stateGroupOf('Dhami releases BJP list for Uttarakhand polls'), 'uk-pb')
  assert.equal(stateGroupOf('Goa polls: Congress names candidates'), 'mn-goa')
  assert.equal(stateGroupOf('EC announces dates for five states'), 'up')
  assert.deepEqual(groupCaps(25), { up: 20, 'uk-pb': 4, 'mn-goa': 1 })
  assert.deepEqual(groupCaps(20), { up: 16, 'uk-pb': 3, 'mn-goa': 1 })
  assert.deepEqual(groupCaps(0), { up: 0, 'uk-pb': 0, 'mn-goa': 0 })
})

test('a group that used its share waits, unless the story is a top story', () => {
  const base = { sentToday: 5, sentLastHour: 1, dailyCap: 25, hourlyCap: 8, topScore: 70 }
  assert.equal(electionBudgetAllows({ ...base, group: 'mn-goa', groupSentToday: 1, score: 50 }).ok, false)
  assert.equal(electionBudgetAllows({ ...base, group: 'mn-goa', groupSentToday: 1, score: 75 }).ok, true)
  assert.equal(electionBudgetAllows({ ...base, group: 'up', groupSentToday: 4, score: 40 }).ok, true)
  assert.equal(electionBudgetAllows({ ...base, group: 'uk-pb', groupSentToday: 4, score: 40 }).ok, false)
})

test("leaders' statements count as election updates, and a line must say who said it", () => {
  assert.ok(isStatementStory(['Akhilesh Yadav slams Yogi over jobs, says BJP fears defeat in UP']))
  assert.ok(isStatementStory(['मायावती का सपा पर हमला, कहा- दलितों को धोखा दिया']))
  assert.ok(!isStatementStory(['Polling begins in 58 seats of western UP']))
  assert.ok(isElectionUpdate(['Akhilesh Yadav slams Yogi over jobs ahead of UP polls']))
  assert.ok(hasAttribution('Akhilesh Yadav said the BJP fears defeat in Uttar Pradesh.'))
  assert.ok(!hasAttribution('The BJP fears defeat in Uttar Pradesh.'))
  assert.ok(hasAttributionHi('अखिलेश यादव ने कहा कि भाजपा उत्तर प्रदेश में हार से डरी हुई है।'))
  assert.ok(!hasAttributionHi('भाजपा उत्तर प्रदेश में हार से डरी हुई है।'))
})
