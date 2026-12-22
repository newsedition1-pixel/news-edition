import test from 'node:test'
import assert from 'node:assert/strict'
import {
  ELECTION_DAILY_CAP_DEFAULT, ELECTION_HOURLY_CAP_DEFAULT, alertLanguageOf, electionBudgetAllows, electionCandidates, electionDailyCap, electionHourlyCap,
  hindiElectionsOn, isElectionUpdate, isStateElectionText,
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
