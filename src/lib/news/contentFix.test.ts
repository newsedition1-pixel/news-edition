import { test } from 'node:test'
import assert from 'node:assert/strict'
import { analysisSection, articleHealth, cleanStoredArticle, draftIssues, filterFaqs, fixLiteralEscapes, isSpecificPoint, metaSourceHits, removeRelatedBlock, stripMetaSourceSentences } from './contentFix'

test('literal \\n sequences from the model are turned into real line breaks', () => {
  assert.equal(fixLiteralEscapes('<p>One.</p>\\n\\n<h2>Two</h2>\\n<p>Three.</p>'), '<p>One.</p>\n\n<h2>Two</h2>\n<p>Three.</p>')
})

test('talk about "the reports" is found; a named document is not', () => {
  assert.equal(metaSourceHits('The reports do not mention how many people were hurt.').length, 1)
  assert.equal(metaSourceHits('Market experts quoted in the reports say buyers are cautious.').length, 1)
  assert.equal(metaSourceHits('Sources said the talks failed.').length, 1)
  assert.equal(metaSourceHits('The exact amount was not specified.').length, 1)
  assert.equal(metaSourceHits('The CAG report says the project ran late. The FIR names three men.').length, 0)
  assert.equal(metaSourceHits('Police said 12 people were hurt in the blast.').length, 0)
  // An official answering the media is news, not talk about our sources.
  assert.equal(metaSourceHits('The Court described media reports suggesting the presence of a religious leader as "misleading".').length, 0)
  assert.equal(metaSourceHits('The ministry denied reports that the scheme would end.').length, 0)
})

test('the "reports do not say" sentences are removed and an empty paragraph goes with them', () => {
  const html = '<p>Twelve people were hurt. The reports do not mention their names.</p><p>The reports do not say when.</p><h2>Next</h2>'
  const out = stripMetaSourceSentences(html)
  assert.equal(out.html, '<p>Twelve people were hurt.</p><h2>Next</h2>')
  assert.equal(out.removed, 2)
})

const body = 'Delhi luxury home prices rose by up to 23% in 2026, led by South-Central Delhi. North Goa villa prices fell 3% to 5% as buyers moved to smaller homes. Rents in Delhi rose 13% over the year.'

test('FAQs that bring a new figure, restate the body or talk about the sources are dropped', () => {
  const r = filterFaqs([
    { question: 'Did Bengaluru launch more projects?', answer: 'Yes, it added about 19,911 units.' },
    { question: 'What happened to North Goa?', answer: 'North Goa villa prices fell 3% to 5% as buyers moved to smaller homes.' },
    { question: 'Who are the buyers?', answer: 'The reports do not say.' },
    { question: 'Which part of Delhi led?', answer: 'South-Central Delhi saw the steepest climb.' },
    { question: 'Did rents move too?', answer: 'Yes. Delhi rents went up by 13%.' },
  ], body)
  assert.deepEqual(r.faqs.map((f) => f.question), ['Which part of Delhi led?', 'Did rents move too?'])
  assert.equal(r.dropped.length, 3)
})

test('fewer than two good FAQs means no FAQ block', () => {
  const r = filterFaqs([{ question: 'Which part of Delhi led?', answer: 'South-Central Delhi saw the steepest climb.' }], body)
  assert.deepEqual(r.faqs, [])
})

test('a "what it means" point must name something concrete', () => {
  assert.equal(isSpecificPoint('This could make homes costlier for tenants.'), false)
  assert.equal(isSpecificPoint("Delhi's tenants could pay more as supply stays tight."), true)
  assert.equal(isSpecificPoint('Supreme Court lawyers may file new pleas.'), true)
  assert.equal(isSpecificPoint('Buyers may wait for prices to settle.'), false)
  assert.equal(isSpecificPoint('The 13% rent rise could push tenants out.'), true)
  assert.equal(isSpecificPoint('This puts pressure on the Haridwar administration.'), true)
  const generic = '<h2>What it means for buyers</h2><p>This suggests demand is strong.</p><p>This could mean higher costs.</p><p>Buyers may wait.</p>'
  assert.deepEqual(analysisSection(generic), { points: 3, specific: 0, heading: 'What it means for buyers' })
  assert.match(draftIssues(generic, []).join(' '), /generic/)
  const specific = '<h2>Why it matters for Noida</h2><p>The 9% jump in Sector 150 could draw buyers.</p><p>Gurugram launches fell 6%, which may slow supply.</p>'
  assert.deepEqual(draftIssues(specific, []), [])
})

test('draft issues catch talk about the reports in the body and in FAQ answers', () => {
  assert.match(draftIssues('<p>The reports do not mention the cause.</p>', []).join(' '), /talks about its own sources/)
  assert.match(draftIssues('<p>Fine.</p>', [{ question: 'Why?', answer: 'Reports suggest a fault.' }]).join(' '), /talks about its own sources/)
})

test('the old related-reading block is removed, the new heading stays', () => {
  const html = '<p>A</p><h2>Related reading on NewsEdition</h2><ul><li><a href="/article/x">X</a></li></ul><h2>More on this story</h2><ul><li>Y</li></ul>'
  assert.equal(removeRelatedBlock(html), '<p>A</p><h2>More on this story</h2><ul><li>Y</li></ul>')
})

test('cleaning a stored article lists what changed and keeps the facts', () => {
  const c = cleanStoredArticle({ content: '<p>Twelve hurt in Pune.</p>\\n<p>The reports do not mention names.</p><h2>Related reading on NewsEdition</h2><ul><li>Z</li></ul>', faqs: [{ question: 'Q', answer: 'The reports do not say.' }] }, { dropRelated: true })
  assert.equal(c.content.includes('Twelve hurt in Pune.'), true)
  assert.equal(c.content.includes('reports'), false)
  assert.equal(c.content.includes('Related reading'), false)
  assert.equal(c.faqs, null)
  assert.ok(c.changes.length >= 3)
})

test('health: a horoscope or a short article is weak, a long sourced one is not', () => {
  const horoscope = articleHealth({ title: 'December 22 horoscope: fresh starts for all signs', content: `<p>${'word '.repeat(500)}</p>`, faqs: null })
  assert.equal(horoscope.weak, true)
  assert.match(horoscope.reasons.join(' '), /horoscope/)
  const good = articleHealth({ title: 'HC orders UP to finish court portal', content: `<p>The Allahabad High Court said in its order that "the work must end by March 31". ${'The bench heard the plea on Monday in Prayagraj. '.repeat(60)}</p>`, faqs: null })
  assert.equal(good.weak, false)
})

test('publish gate: a clean article passes; faults keep it as a draft with reasons', async () => {
  const { publishGate } = await import('./contentFix')
  const para = '<p>The Allahabad High Court said in its order on Tuesday that the Uttar Pradesh government must finish the e-court portal by March 31, 2027, and pay Rs 9 crore to the vendor.</p>'
  const good = `${para.repeat(14)}<h2>What it means for Prayagraj litigants</h2><p>The March 31 deadline gives the state 97 days.</p><p>The Rs 9 crore payment clears the vendor dispute.</p><h2>More on this story</h2><ul><li>x</li></ul><div class="article-sources"><h2>Further reading</h2></div>`
  assert.deepEqual(publishGate({ html: good, faqs: [], primaryKind: 'document', outletHits: [], photoCover: true }), [])
  const bad = publishGate({
    html: `<p>The reports do not mention the cause.</p><h2>What it means</h2><p>This could matter.</p><p>Buyers may wait.</p><h2>Related reading on NewsEdition</h2><ul><li>y</li></ul><div class="article-sources"><p><em>Cover image (file photo): X, CC BY, via Wikimedia Commons.</em></p></div>`,
    faqs: [1, 2, 3, 4].map((n) => ({ question: `Q${n}?`, answer: `Answer ${n}.` })),
    primaryKind: null,
    outletHits: ['according to The Hindu'],
    photoCover: true,
  }).join(' | ')
  for (const want of ['no official document', 'only', 'talks about', 'generic', '4 FAQs', 'news outlet', 'old related-reading', 'image credit']) assert.match(bad, new RegExp(want))
})

test('the AI-illustration line is hidden and captions lose file-name leftovers', async () => {
  const { hideAiCoverLabel, cleanCaption } = await import('./contentFix')
  assert.equal(hideAiCoverLabel('<h2>Further reading</h2><p><em>Cover image: AI-generated illustration, not a photograph of the event.</em></p>'), '<h2>Further reading</h2>')
  assert.equal(cleanCaption('File:Tehran skyline (2).jpg'), 'Tehran skyline')
  assert.equal(cleanCaption('Iranian missile on display (2)'), 'Iranian missile on display')
  assert.equal(cleanCaption('Class of 2026'), 'Class of 2026')
})
