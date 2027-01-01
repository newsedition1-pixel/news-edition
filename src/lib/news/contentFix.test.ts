import { test } from 'node:test'
import assert from 'node:assert/strict'
import { analysisSection, articleHealth, cleanCaption, cleanStoredArticle, draftIssues, filterFaqs, fixLiteralEscapes, isSpecificPoint, metaSourceHits, removeRelatedBlock, stripMetaSourceSentences } from './contentFix'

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
  assert.deepEqual(analysisSection(generic), { points: 3, specific: 0, speculative: 3, heading: 'What it means for buyers' })
  assert.match(draftIssues(generic, []).join(' '), /generic/)
  const specific = '<p>Flats in Sector 150 cost 9% more and Gurugram launches fell 6%.</p><h2>Why it matters for Noida</h2><p>Buyers in Sector 150 now pay 9% more than a year ago.</p><p>Gurugram launches fell 6%, so fewer new flats reach the market this year.</p>'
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
  const good = `${para.repeat(14)}<h2>What it means for Prayagraj litigants</h2><p>The March 31, 2027 deadline binds the Uttar Pradesh government.</p><p>The Rs 9 crore payment clears the vendor dispute.</p><h2>More on this story</h2><ul><li>x</li></ul><div class="article-sources"><h2>Further reading</h2></div>`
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

// 25 Dec 2026 morning check: FAQs that repeat the body or bring in what it never says, guessing "what it means" points,
// and links on bare place names.
test('filterFaqs drops an answer built on words the article never uses', async () => {
  const { filterFaqs, novelWords } = await import('./contentFix')
  const body =
    'Chief minister Yogi Adityanath said his government has given jobs in the public sector to 10.25 lakh young people. ' +
    'He alleged that before 2017 a government job needed personal recommendations or money, that exams were delayed and results withheld. ' +
    'He said cheating rackets have been curbed under his administration and recruitment is now transparent.'
  const faqs = [
    { question: 'How many jobs were given?', answer: 'Adityanath says 10.25 lakh young people got public sector jobs.' },
    { question: 'What did he say about recruitment?', answer: 'He alleged earlier recruitment was marred by corruption, while his government prioritised fairness and proper reservation policies.' },
    { question: 'What changed about cheating rackets?', answer: 'He says the rackets have been curbed and recruitment is transparent now.' },
  ]
  assert.ok(novelWords(faqs[1].answer, body).includes('reservation'))
  const r = filterFaqs(faqs, body, 3)
  assert.deepEqual(r.faqs.map((f) => f.question), ['How many jobs were given?', 'What changed about cheating rackets?'])
  assert.match(r.dropped.join(' '), /goes beyond the article/)
})

test('filterFaqs keeps answers that reword the article with plain words', async () => {
  const { filterFaqs } = await import('./contentFix')
  const body =
    'The Kerala High Court ordered on 17 December that the status quo be maintained on the planning regulation until the Union government files its response. ' +
    'Vessel operators apply to the Lakshadweep administration, which checks each application for cargo details and island requirements before permission is granted.'
  const faqs = [
    { question: 'What approvals are needed?', answer: 'Operators must apply to the Lakshadweep administration, which checks cargo details before granting permission.' },
    { question: 'Is the regulation in force?', answer: 'Not for now: the Kerala High Court ordered the status quo until the Union government responds.' },
  ]
  assert.equal(filterFaqs(faqs, body, 3).faqs.length, 2)
})

test('a "what it means" section of guesses is sent back, and held when every point guesses', async () => {
  const { analysisSection, draftIssues, isSpeculativePoint, publishGate } = await import('./contentFix')
  assert.equal(isSpeculativePoint('This could mean lekhpals across Uttar Pradesh will receive higher payments.'), true)
  assert.equal(isSpeculativePoint('The numbers cited by Adityanath suggest hiring has accelerated since 2017.'), true)
  assert.equal(isSpeculativePoint('Revenue inspectors get ₹500 a month from January, up from ₹25 since 1986.'), false)
  assert.equal(isSpeculativePoint('The order was passed on 12 May by the Kerala High Court.'), false)
  const guesses =
    '<h2>What it means for revenue staff</h2><p>This could mean lekhpals in Uttar Pradesh receive higher payments from 2027.</p>' +
    '<p>The figures from Adityanath suggest hiring has grown since 2017.</p><p>The statements imply the Lucknow government wants to look merit-focused.</p>'
  const a = analysisSection(guesses)
  assert.equal(a?.speculative, 3)
  assert.ok(draftIssues(guesses, []).some((i) => /guesses/.test(i)))
  const words = Array.from({ length: 420 }, (_, i) => `word${i}`).join(' ')
  const gate = publishGate({ html: `<p>${words}</p>${guesses}`, faqs: [], primaryKind: 'statement', outletHits: [], photoCover: false })
  assert.ok(gate.includes('"what it means" section is only guesses'))
  const plain = guesses.replace('This could mean lekhpals in Uttar Pradesh receive', 'Lekhpals in Uttar Pradesh receive').replace('suggest hiring has grown', 'show hiring has grown')
  assert.ok(!publishGate({ html: `<p>${words}</p>${plain}`, faqs: [], primaryKind: 'statement', outletHits: [], photoCover: false }).some((i) => /guesses/.test(i)))
})

test('cleanStoredArticle takes links off bare place and institution names, not off story titles', async () => {
  const { cleanStoredArticle } = await import('./contentFix')
  const html =
    '<p>Intro.</p><p>He said <a href="/article/akhilesh-seat-talks">Uttar Pradesh</a> is a breakthrough. In <a href="/article/renaming">West Bengal</a> too.</p>' +
    '<p>Ask <a href="/article/x">Suvendu Adhikari</a>.</p><h2>More on this story</h2><ul><li><a href="/article/hc">Allahabad High Court rebukes UP for delay</a></li></ul>'
  const r = cleanStoredArticle({ content: html, faqs: null })
  assert.match(r.content, /He said Uttar Pradesh is/)
  assert.match(r.content, /In West Bengal too/)
  // A person's name loses its link too (owner rule 25 Dec 2026; 28 Dec: "DK Shivakumar" opened a Karnataka story).
  assert.match(r.content, /Ask Suvendu Adhikari\./)
  assert.match(r.content, /<a href="\/article\/hc">Allahabad High Court rebukes UP for delay<\/a>/)
  assert.ok(r.changes.some((c) => /3 link/.test(c)))
})

// 25 Dec 2026 night check: an Arabic word in a heading and a "Ravi Kapoor" who appears only in the analysis.
test('words in another script are found, accented Latin is not', async () => {
  const { foreignScriptWords } = await import('./contentFix')
  assert.deepEqual(foreignScriptWords('What it means for قانون and the retail sector'), ['قانون'])
  assert.deepEqual(foreignScriptWords('The impact of El Niño on José’s café, ₹500 and 10%'), [])
  assert.deepEqual(foreignScriptWords('He said नमस्ते to the crowd'), ['नमस्ते'])
})

test('names and quotations that only the analysis or the FAQs give are caught, and the draft goes back', async () => {
  const { draftIssues, newInAnalysisOrFaq, publishGate } = await import('./contentFix')
  const html =
    '<p>Praveen Govind of Deloitte India expects 10 per cent growth in 2027. Kumar Rajagopalan said "accuracy is the one retailers break most".</p>' +
    '<h2>What it means for قانون and the retail sector</h2><ul><li>Praveen Govind’s projection points to faster growth in 2027.</li>' +
    '<li>Ravi Kapoor’s comments on responsible business practices underline the need for rules.</li></ul><h2>What happens next</h2><p>Retailers await January.</p>'
  assert.deepEqual(newInAnalysisOrFaq(html, []), ['Ravi Kapoor'])
  assert.deepEqual(newInAnalysisOrFaq(html, [{ question: 'Who spoke?', answer: 'Rajagopalan said "customers forgive least" about accuracy.' }]), ['Ravi Kapoor', '“customers forgive least”'])
  const issues = draftIssues(html, [])
  assert.ok(issues.some((i) => /another script/.test(i)))
  assert.ok(issues.some((i) => /Ravi Kapoor/.test(i)))
  const words = Array.from({ length: 420 }, (_, i) => `word${i}`).join(' ')
  const gate = publishGate({ html: `<p>${words}</p>${html}`, faqs: [], primaryKind: 'statement', outletHits: [], photoCover: false })
  assert.ok(gate.some((i) => /another script/.test(i)))
  assert.ok(gate.some((i) => /Ravi Kapoor/.test(i)))
})

test('a licensed photo dated years before the story is not a cover (26 Dec 2026)', async () => {
  const { staleCaptionYear } = await import('./contentFix')
  const now = new Date('2026-12-26T12:00:00Z')
  assert.equal(staleCaptionYear('Episcopal Conference of the Democratic Republic of the Congo in Kinshasa December 2016', 'Kinshasa floods kill at least 115', now), 2016)
  assert.equal(staleCaptionYear('Lucknow skyline at dusk', 'Lucknow search ends', now), null)
  assert.equal(staleCaptionYear('Kumbh Mela 2025 at Prayagraj', 'Kumbh 2027 preparations', now), null)
  assert.equal(staleCaptionYear('Babri Masjid in 1992', 'Ayodhya court revisits 1992 demolition case', now), null)
})

test('a news outlet named anywhere in the text is caught, ordinary words are not (27 Dec 2026)', async () => {
  const { knownOutletNames, draftIssues } = await import('./contentFix')
  assert.deepEqual(knownOutletNames('He spoke at the Hindustan Times Digital Streams Millennial Awards in Lucknow.'), ['Hindustan Times'])
  assert.deepEqual(knownOutletNames('The mint has an express line; the Andhra Pradesh (AP) government said.'), [])
  assert.ok(draftIssues('<p>He spoke at the Hindustan Times awards.</p>', []).some((i) => /news outlet/.test(i)))
})

test('a headline or description number the article never gives is caught (28 Dec 2026)', async () => {
  const { summaryNumbersNotInBody, draftIssues } = await import('./contentFix')
  const body = 'Three people died in Bandipora and four tourists from Odisha died in a rockfall near Banihal in 2026.'
  assert.deepEqual(summaryNumbersNotInBody(['Avalanches and rockfall kill 8 in Kashmir'], body), ['8'])
  assert.deepEqual(summaryNumbersNotInBody(['Four tourists among those killed in 2026 Kashmir rockfall'], body), [])
  assert.ok(draftIssues(`<p>${body}</p>`, [], ['Eleven dead in Kashmir']).some((i) => /number the article never gives/.test(i)))
})

test('28 Dec 2026 watch: analysis figures, credited claims, "reports from" tolls and initials links are caught', async () => {
  const { newInAnalysisOrFaq, metaSourceHits, unlinkBroadAnchors } = await import('./contentFix')
  const body = '<p>Police shot Rubel Sheikh on December 25. Superintendent of Police Iraj Raja said 22 trucks were stopped.</p>'
  const seventh = `${body}<h2>What it means for the case</h2><ul><li>This is the seventh police shooting since the BJP formed the government.</li><li>The court wants a report from the state on the 22 trucks.</li></ul>`
  assert.ok(newInAnalysisOrFaq(seventh, []).includes('the figure 7th'))
  const credited = `${body}<h2>What it means for Ballia</h2><ul><li>Police have taken one of the largest actions on the border, according to Superintendent of Police Iraj Raja.</li></ul>`
  assert.ok(newInAnalysisOrFaq(credited, []).some((x) => /credits a claim/.test(x)))
  const plain = `${body}<h2>What it means for Ballia</h2><ul><li>All 22 trucks stopped on December 25 were moving without a transit pass.</li></ul>`
  assert.deepEqual(newInAnalysisOrFaq(plain, []), [])
  assert.equal(metaSourceHits('Reports from Assam indicate that the total casualties could be as high as 18.').length, 1)
  assert.equal(unlinkBroadAnchors('<p><a href="/article/karnataka-cow-bill">DK Shivakumar</a> visited Goa.</p>').html, '<p>DK Shivakumar visited Goa.</p>')
})

test('29 Dec 2026 watch: allegation headlines, Top N, unnamed sources, off-place headings and off-target links', async () => {
  const { allegationAsFact, topNShortfall, unnamedSourceLines, headingPlaceMismatch, unlinkBroadAnchors, storyFaults } = await import('./contentFix')
  const body = 'Punjab Police have detained two men accused of being part of an ISI-backed terror network in the killing of an officer. Police said more arrests are likely.'
  assert.ok(allegationAsFact(['Two Held for Murder Linked to ISI-Backed Terror Network'], body))
  assert.equal(allegationAsFact(['Two Held for Murder, Police Allege ISI Links'], body), null)
  assert.ok(topNShortfall('Top 10 IPO Stories of 2026', '<h2>A</h2><p>x</p><h2>B</h2><p>y</p>'))
  assert.equal(topNShortfall('Top 3 IPOs', '<h2>A</h2><h2>B</h2><h2>C</h2>'), null)
  assert.equal(unnamedSourceLines('Officials stated, “With the court resolving the issue, buyers have regained hope.” The Authority collected money.').length, 1)
  assert.equal(unnamedSourceLines('Out of 336 IPOs reviewed by analysts, 158 traded lower.').length, 1)
  assert.equal(unnamedSourceLines('Local officials said there were about 130 attacks.').length, 0)
  const zap = `<h2>How officials described the recent Zaporizhzhia attacks</h2><p>${'In Sumy region a drone hit a shelter and in Kharkiv two cars were struck. '.repeat(4)}</p>`
  assert.ok(headingPlaceMismatch(zap, 'Three killed in Zaporizhzhia as Russia and Ukraine swap prisoners'))
  assert.equal(unlinkBroadAnchors('<p>In <a href="/article/mohammed-shami-begins-process-to-shift-voter-registration">Amroha</a> on Sunday.</p>').html, '<p>In Amroha on Sunday.</p>')
  assert.match(unlinkBroadAnchors('<p>The <a href="/article/aqua-line-extension-approved">Aqua Line extension</a> opens.</p>').html, /<a href/)
  assert.equal(storyFaults(`<p>${body}</p>`, ['Two Held for Murder Linked to ISI-Backed Terror Network']).length, 1)
})

test('30 Dec 2026 watch: "available material" filler, honours not in the source, counts over a state, quoted headline words', async () => {
  const { metaSourceHits, honoursNotInSource, peopleCountOverPopulation, summaryQuotesNotInBody, storyFaults } = await import('./contentFix')
  assert.equal(metaSourceHits('No reaction from the state government or police to these political statements was included in the available material.').length, 1)
  assert.deepEqual(honoursNotInSource('Francis Halzen, a leading neutrino scientist and Nobel laureate, said so.', 'Francis Halzen, who leads IceCube, said so.'), ['Nobel laureate'])
  assert.deepEqual(honoursNotInSource('Nobel laureate Amartya Sen spoke.', 'Nobel laureate Amartya Sen spoke at the event.'), [])
  assert.ok(peopleCountOverPopulation('Telangana Water Crisis: Govt Shifts Focus', 'Rice stocks give a buffer for 42 crore beneficiaries until November 2027.'))
  assert.equal(peopleCountOverPopulation('Uttar Pradesh ration drive', 'The scheme covers 15 crore beneficiaries.'), null)
  assert.deepEqual(summaryQuotesNotInBody(["Rijiju Calls Congress 'Anarchic' After Walkout"], 'Rijiju said Congress wants every matter decided on the streets.'), ['Anarchic'])
  assert.deepEqual(summaryQuotesNotInBody(["Trump warns Cuba of 'force like never seen'"], 'Trump said any retaliation will be met with force like they have never seen.'), [])
  assert.equal(storyFaults('<p>Rijiju said Congress wants every matter decided on the streets.</p>', ["Rijiju Calls Congress 'Anarchic'"]).length, 1)
})

test('cleanCaption drops a file running number but keeps a year (1 Jan 2027)', () => {
  assert.equal(cleanCaption('US Interest section Havana 4495'), 'US Interest section Havana')
  assert.equal(cleanCaption('Havana skyline 2019'), 'Havana skyline 2019')
  assert.equal(cleanCaption('Boeing 747 at Delhi'), 'Boeing 747 at Delhi')
  assert.equal(cleanCaption('Kerala_High_Court_0123'), 'Kerala_High_Court')
})
