import { test } from 'node:test'
import assert from 'node:assert/strict'
import { addIssue, checkPhotoSlot, checkStory, isMagazinePath, issueMeta, monthWindow, parseIssues, previousMonth, quoteInSource } from './issue'

test('the issue on 1 January 2027, 9 AM IST, is about December 2026', () => {
  assert.equal(previousMonth(new Date('2027-01-01T03:30:00Z')), '2026-12')
  assert.equal(previousMonth(new Date('2027-02-01T03:30:00Z')), '2027-01')
  // 31 Jan 2027, 11:59 PM IST is still January: the issue would be December's
  assert.equal(previousMonth(new Date('2027-01-31T18:29:00Z')), '2026-12')
})

test('a month runs from IST midnight to IST midnight', () => {
  const { from, to } = monthWindow('2026-12')
  assert.equal(from.toISOString(), '2026-11-30T18:30:00.000Z')
  assert.equal(to.toISOString(), '2026-12-31T18:30:00.000Z')
})

test('issue numbers follow on from November 2026 (issue 1)', () => {
  assert.equal(issueMeta('2026-12').issue_no, 2)
  assert.equal(issueMeta('2027-01').issue_no, 3)
  assert.equal(issueMeta('2026-12').period, '1–31 December 2026')
  assert.equal(issueMeta('2027-02').period, '1–28 February 2027')
  assert.equal(issueMeta('2026-12').next_label, 'January')
  assert.equal(issueMeta('2026-12').fileName, 'newsedition-magazine-december-2026.pdf')
})

test('only magazine PDFs may be uploaded', () => {
  assert.equal(isMagazinePath('magazine/2026-12/newsedition-magazine-december-2026.pdf'), true)
  assert.equal(isMagazinePath('magazine/2026-12/../x.pdf'), false)
  assert.equal(isMagazinePath('newsroom/2026-12-01/a-long.mp4'), false)
})

test('the issue list keeps one entry per month, newest first, own Blob links only', () => {
  const a = { month: '2026-12', label: 'December 2026', url: 'https://abc.public.blob.vercel-storage.com/magazine/2026-12/a.pdf', bytes: 1, pages: 40, createdAt: 'x' }
  const b = { ...a, month: '2027-01', label: 'January 2027' }
  const list = addIssue(addIssue([], a), b)
  assert.deepEqual(list.map((x) => x.month), ['2027-01', '2026-12'])
  assert.equal(addIssue(list, { ...a, bytes: 2 }).length, 2)
  assert.equal(parseIssues(JSON.stringify([{ ...a, url: 'https://evil.example/magazine/a.pdf' }])).length, 0)
  assert.equal(parseIssues('not json').length, 0)
})

test('a quote is kept only when it is in the source', () => {
  const src = 'Ram Gopal Yadav said: "There is no lack of seriousness on our part." He added more.'
  assert.equal(quoteInSource('“There is no lack of seriousness on our part.”', src), true)
  assert.equal(quoteInSource('We will win every seat in the state.', src), false)
})

test('checkStory drops invented quotes and outlet credits, keeps the rest', () => {
  const src = 'Sharma said: "Investors should take one step forward." The policy covers paddy straw. Capacity is 450 tonnes a day.'
  const raw = {
    kicker: 'Uttar Pradesh · Energy', headline: 'From stubble to fuel', standfirst: 'A new policy for farm waste.',
    body: [
      'The policy, according to PTI, covers paddy straw and sugarcane leaves at district level, and investors can choose where to build plants. ' + 'word '.repeat(140),
      { h: 'The pitch' },
      '“Investors should take one step forward,” Sharma said. ' + 'word '.repeat(140),
      '“We will double farm incomes by March,” Sharma said, a line he never spoke. ' + 'word '.repeat(20),
    ],
    quote: { text: 'Farmers will be rich.', by: 'AK Sharma' },
    factbox: { title: 'At a glance', rows: [['Capacity', '450 tonnes a day'], ['Made up', '9,999 plants'], ['Bad']] },
  }
  const { story, issues } = checkStory(raw, 'bio', 'up', src)
  assert.ok(story)
  assert.equal(story.quote, undefined)
  assert.equal(story.body.length, 3)
  assert.ok(!JSON.stringify(story.body).includes('PTI'))
  assert.equal(story.factbox, undefined) // only one real row left
  assert.ok(issues.length >= 2)
})

test('checkStory refuses a story that is too short', () => {
  const { story } = checkStory({ kicker: 'k', headline: 'h', standfirst: 's', body: ['One line.', 'Two line.'] }, 'x', 'india', '')
  assert.equal(story, null)
})

test('photo requests: a person, or a place with words the file must match', () => {
  assert.deepEqual(checkPhotoSlot({ person: 'Yogi Adityanath' }, 'p5'), { id: 'p5', person: 'Yogi Adityanath', landscape: false })
  assert.deepEqual(checkPhotoSlot({ categories: ['Har Ki Pauri'], must: ['Pauri!', 'ha'] }, 'p6'), { id: 'p6', categories: ['Har Ki Pauri'], search: [], must: 'pauri', landscape: true })
  assert.equal(checkPhotoSlot({}, 'p7'), null)
})
