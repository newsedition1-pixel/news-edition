import { test } from 'node:test'
import assert from 'node:assert/strict'
import { clipDocumentText, clipRules, parseMatch, parseTranslation, translateUserPrompt } from './clipPrompt'

const good = {
  headline: 'Akhilesh Yadav says BJP is afraid of the voter list revision',
  speaker: 'Akhilesh Yadav',
  role: 'Samajwadi Party chief',
  place: 'Lucknow',
  summary: 'Akhilesh Yadav spoke to reporters in Lucknow.',
  quotes: ['The BJP is afraid of the people.'],
  keywords: ['Akhilesh Yadav', 'BJP', 'voter list'],
  isStatement: true,
  newsValue: 72,
  up: true,
  material: 'The BJP is afraid of the people. They want to remove names from the voter list. We will not let that happen in Uttar Pradesh.',
}

test('parseTranslation keeps a good answer and refuses a thin one', () => {
  const st = parseTranslation(JSON.stringify(good))
  assert.ok(st)
  assert.equal(st!.newsValue, 72)
  assert.equal(st!.up, true)
  assert.equal(parseTranslation(JSON.stringify({ ...good, material: 'too short' })), null)
  assert.equal(parseTranslation('{bad'), null)
  assert.equal(parseTranslation(JSON.stringify({ ...good, newsValue: 'x', isStatement: 'yes' }))!.isStatement, false)
})

test('parseMatch reads a 1-based answer within range', () => {
  assert.equal(parseMatch('{"match":2}', 3), 1)
  assert.equal(parseMatch('{"match":0}', 3), null)
  assert.equal(parseMatch('{"match":4}', 3), null)
  assert.equal(parseMatch('nope', 3), null)
})

test('the clip document names the speaker and keeps the quotes; rules ban naming outlets', () => {
  const st = parseTranslation(JSON.stringify(good))!
  const doc = clipDocumentText(st)
  assert.match(doc, /Akhilesh Yadav, Samajwadi Party chief in Lucknow/)
  assert.match(doc, /"The BJP is afraid of the people\."/)
  assert.ok(clipRules(st).some((r) => /Never name any news agency/.test(r)))
  assert.match(translateUserPrompt({ title: 'ह', transcript: 'बोले' }), /<spoken_words>बोले<\/spoken_words>/)
})

test('event clips: the kind is read, and the article rules build on the reports, not on quotes', () => {
  const ev = parseTranslation(JSON.stringify({ ...good, speaker: '', quotes: [], kind: 'event', isStatement: false, headline: 'Fire breaks out at a factory in Pali, fire tenders at the spot' }))!
  assert.equal(ev.kind, 'event')
  assert.match(clipDocumentText(ev), /^Video of the event in Lucknow/)
  assert.ok(clipRules(ev).some((r) => /officials and named people say in the reports/.test(r)))
  assert.ok(!clipRules(ev).some((r) => /Quote/.test(r)))
  assert.equal(parseTranslation(JSON.stringify({ ...good, kind: 'odd' }))!.kind, 'statement')
})
