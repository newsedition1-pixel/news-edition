import test from 'node:test'
import assert from 'node:assert/strict'
import { MOVING_FACTS, STATUS_CHECKED_ON, VOTER_STEPS, isUpElectionStory, statusFresh } from './upElection'

test('UP election stories are found by headline, tags or summary', () => {
  assert.ok(isUpElectionStory({ title: 'Akhilesh Yadav says seat-sharing talks with Congress are in the final stage' }))
  assert.ok(isUpElectionStory({ title: 'BSP to contest all 403 seats alone, says Mayawati' }))
  assert.ok(isUpElectionStory({ title: 'Parties finalise candidates', tags: ['UP election 2027'] }))
  assert.ok(isUpElectionStory({ title: 'Mohammed Shami joins RLD', excerpt: 'The cricketer may get a ticket from Amroha.' }))
})

test('other stories are not', () => {
  assert.ok(!isUpElectionStory({ title: 'Punjab election: parties name candidates' }))
  assert.ok(!isUpElectionStory({ title: 'Fog delays flights at Lucknow airport' }))
  assert.ok(!isUpElectionStory({ title: 'Prices go up before the vote in Kerala' }))
})

test('headlines on another subject that share the words stay off the page', () => {
  const tags = ['uttar pradesh', 'samajwadi party', 'candidates', 'assembly election']
  for (const title of [
    'Aspirants in Prayagraj demand TGT-PGT re-exam, UPESSC insists process was fair',
    'Delimitation Bill Sparks Debate Over Use of 2011 Census and Seat Expansion',
    "Ambedkar Nagar lawyer's complaint sparks Sonia Gandhi voter list FIR",
    'SP Pushes for Congress Alliance in Uttarakhand as Old Wounds Resurface',
  ]) assert.ok(!isUpElectionStory({ title, tags }), title)
  for (const title of [
    'UP polls about protecting Sanatan Dharma, says West Bengal CM Adhikari',
    'SP Objects to Congress Bihar Yatra as Seat-Sharing Stalls in UP',
    'Mohammed Shami Begins Process to Shift Voter Registration from Kolkata to UP',
    'Why the Nishad Party Matters for BJP’s Power Play in Uttar Pradesh',
  ]) assert.ok(isUpElectionStory({ title, tags }), title)
})

test('facts that move are shown only for two weeks after they were checked', () => {
  assert.ok(MOVING_FACTS.length > 0)
  assert.ok(statusFresh(new Date(`${STATUS_CHECKED_ON}T12:00:00+05:30`)))
  assert.ok(statusFresh(new Date('2027-01-15T12:00:00+05:30'), '2027-01-01'))
  assert.ok(!statusFresh(new Date('2027-01-17T12:00:00+05:30'), '2027-01-01'))
  assert.ok(!statusFresh(new Date('2026-12-30T12:00:00+05:30'), '2027-01-01'))
})

test('the steps link only to the Election Commission', () => {
  for (const s of VOTER_STEPS) if (s.link) assert.match(s.link.href, /^https:\/\/[a-z]+\.eci\.gov\.in\/$/)
})
