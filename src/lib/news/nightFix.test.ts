import { test } from 'node:test'
import assert from 'node:assert/strict'
import { addNewest, nightRepair } from './nightFix'

const filler = Array.from({ length: 430 }, (_, i) => `fact${i}`).join(' ')
const intro = `<p>Praveen Govind of Deloitte India expects retail growth of about 10 per cent in 2027. Kumar Rajagopalan of the Retailers Association of India said garment sales rose 12 per cent by November, above 2026 levels. ${filler}</p>`
const sources = '<div class="article-sources"><h2>Further reading</h2><ul><li><a href="https://pib.gov.in/x">Release</a></li></ul></div>'

test('a guessing, unsupported "what it means" section is removed and the article stays published', () => {
  const html =
    `${intro}<h2>What it means for قانون and the retail sector</h2><ul><li>This could mean regulations will matter more.</li>` +
    '<li>Ravi Kapoor’s comments underline the need for rules.</li></ul><h2>What happens next</h2><p>The season runs to January.</p>' + sources
  const r = nightRepair({ title: 'Retail sector targets 10% growth in 2027', content: html, faqs: null })
  assert.ok(!r.content.includes('قانون'))
  assert.ok(!r.content.includes('Ravi Kapoor'))
  assert.ok(r.content.includes('What happens next'))
  assert.ok(r.content.endsWith(sources))
  assert.match(r.changes.join(' '), /removed the "what it means" section: words in another script/)
  assert.deepEqual(r.remaining, [])
})

test('links on a person’s name and on a place go, the story-title links stay', () => {
  const html =
    `${intro}<p>Chief Minister <a href="/article/mine-blast">Suvendu Adhikari</a> spoke in <a href="/article/rename">West Bengal</a>.</p>` +
    '<h2>More on this story</h2><ul><li><a href="/article/asansol">Asansol mine blast death toll reaches 33</a></li></ul>'
  const r = nightRepair({ title: 'Muted Christmas', content: html, faqs: null })
  assert.match(r.content, /Chief Minister Suvendu Adhikari spoke in West Bengal\./)
  assert.match(r.content, /<a href="\/article\/asansol">/)
  assert.ok(r.changes.some((c) => /link/.test(c)))
})

test('FAQs that bring in a name the body never gives are dropped; too few left means none', () => {
  const faqs = [
    { question: 'Who expects 10% growth?', answer: 'Praveen Govind of Deloitte India.' },
    { question: 'Who spoke on rules?', answer: 'Ravi Kapoor spoke about responsible business practices.' },
  ]
  const r = nightRepair({ title: 'Retail', content: intro, faqs })
  assert.equal(r.faqs, null)
  assert.ok(r.changes.some((c) => /FAQ/.test(c)))
})

test('what cannot be repaired without writing goes to draft', () => {
  const r = nightRepair({ title: 'Short story', content: '<p>Only a few words here about something in قانون.</p>', faqs: null })
  assert.ok(r.remaining.some((x) => /another script/.test(x)))
  assert.ok(r.remaining.some((x) => /only \d+ words/.test(x)))
})

test('a clean article is left alone', () => {
  const html = `${intro}<h2>What it means for retailers</h2><p>Deloitte India expects 10 per cent growth in 2027, up from 2026.</p><p>Rajagopalan says garment sales rose 12 per cent by November.</p>`
  const r = nightRepair({ title: 'Retail', content: html, faqs: null })
  assert.deepEqual(r.changes, [])
  assert.deepEqual(r.remaining, [])
  assert.equal(r.content, html)
})

test('addNewest keeps the newest first and caps the list', () => {
  assert.deepEqual(addNewest([3, 4, 5], [1, 2], 4), [1, 2, 3, 4])
})

test('a headline stating an allegation as fact is flagged for an editor, not changed or drafted (29 Dec 2026)', () => {
  const html = `<p>Police have detained two men accused of being part of an ISI-backed network. ${filler}</p>`
  const r = nightRepair({ title: 'Two Held for Murder Linked to ISI-Backed Network', content: html, faqs: null })
  assert.equal(r.content, html)
  assert.deepEqual(r.remaining, [])
  assert.equal(r.flags.length, 1)
})
