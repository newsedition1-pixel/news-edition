import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  addDeskEntry, applyEdits, articleText, bodyText, deskPrompt, editFault, finalDeskOn, MAX_TRIES, neededEdits, parseDeskLog, parsePending, pendingState, readDesk, reasonsOf, replaceInHtml, tooThin,
  type DeskArticle, type DeskContext, type Pending,
} from './finalDesks'

const HTML = [
  '<p>Avalanches killed 23 people in Jammu and Kashmir, officials said. Seven died in Gurez and 12 in Kupwara.</p>',
  '<h2>Student confesses to campus murder</h2>',
  '<p>Police said the <a href="/article/budget-2027">accused</a> &quot;admitted&quot; the attack. There are also reports of a second suspect.</p>',
  '<p>There are also reports of more victims.</p>',
  '<h2>More on this story</h2><ul><li><a href="/article/nipah-alert">Nipah alert in Kerala</a></li></ul>',
  '<div class="article-sources"><p>Cover image: AI-generated illustration</p></div>',
].join('\n')

const ART: DeskArticle = {
  title: 'US Gains Control of Venezuela Oil Firm in Trump Deal', seoTitle: 'US Gains Control of Venezuela Oil', seoDescription: 'x'.repeat(130), excerpt: 'The US takes control of the oil company under a deal announced on Thursday.',
  html: HTML, faqs: [{ question: 'How many people died?', answer: 'Officials put the toll at 23 in Jammu and Kashmir alone.' }], section: 'world',
}
const CTX: DeskContext = {
  material: 'The US government will hold a 35% stake in the parent of the oil company, the White House said on Thursday. Officials in Jammu and Kashmir said 23 people died. Venezuela agreed to the Trump deal.',
  sections: [{ slug: 'world', name: 'World' }, { slug: 'state', name: 'State' }], today: 'Friday 1 January 2027',
}
const ok = (score = 8) => JSON.stringify({ problems: [], score })

test('the desks read the article without its sources block, with subheadings and links marked', () => {
  const t = articleText(ART)
  assert.ok(t.includes('## Student confesses to campus murder'))
  assert.ok(!t.includes('AI-generated illustration'))
  assert.ok(t.includes('/article/nipah-alert on the words "Nipah alert in Kerala"'))
  assert.ok(!bodyText(HTML).includes('Nipah'))
  assert.ok(deskPrompt('headline', CTX).includes('state (State)'))
})

test('a desk without a usable answer gives no verdict', () => {
  for (const raw of [null, '', 'sorry', '{}', '{"problems": []}', '{"score": 8}', '{"problems": [], "score": 0}']) assert.equal(readDesk('facts', ART, raw), null)
  assert.equal(readDesk('final', ART, JSON.stringify({ pass: true, problems: [], scores: { facts: 9, headline: 9, clarity: 9 } })), null)
  assert.equal(readDesk('facts', ART, ok())?.pass, true)
  assert.equal(readDesk('facts', ART, ok(5))?.pass, false)
})

test('a blocking fault needs words that are in the article', () => {
  const say = (quote: string) => JSON.stringify({ problems: [{ severity: 'block', quote, what: 'no source' }], score: 8 })
  assert.equal(readDesk('facts', ART, say('There are also reports of a second suspect'))?.pass, false)
  assert.equal(readDesk('facts', ART, say('“admitted” the attack'))?.pass, false)
  assert.equal(readDesk('facts', ART, say('the minister resigned on Monday'))?.pass, true)
  assert.equal(readDesk('facts', ART, say(''))?.pass, true)
})

test('only the final editor passes the whole, with good marks', () => {
  const say = (pass: boolean, facts: number, worth = 8) => readDesk('final', ART, JSON.stringify({ pass, why: 'fine', problems: [], scores: { facts, headline: 8, clarity: 8, worth } }))
  assert.equal(say(true, 8)?.pass, true)
  assert.equal(say(false, 9)?.pass, false)
  assert.equal(say(true, 5)?.pass, false)
  assert.equal(say(true, 6, 5)?.pass, false)
})

test('words are replaced inside one paragraph, links around them stay, an emptied paragraph goes', () => {
  const a = replaceInHtml(HTML, 'There are also reports of a second suspect.', '')
  assert.ok(a?.includes('<a href="/article/budget-2027">accused</a> &quot;admitted&quot; the attack.</p>'))
  assert.ok(a?.includes('more victims'))
  assert.ok(!replaceInHtml(HTML, 'There are also reports of more victims.', '')?.includes('more victims'))
  assert.ok(replaceInHtml(HTML, 'Student confesses to campus murder', 'Student admitted attack, police say')?.includes('<h2>Student admitted attack, police say</h2>'))
  // Across the link: the words are there, the link goes.
  assert.ok(replaceInHtml(HTML, 'the accused "admitted" the attack', 'the suspect was questioned')?.includes('<p>Police said the suspect was questioned.'))
  assert.equal(replaceInHtml(HTML, 'nowhere to be found', ''), null)
})

test('a correction brings in no number, name, outlet or address', () => {
  const body = (put: string) => editFault({ field: 'body', find: 'x', put }, `${CTX.material} ${articleText(ART)}`)
  assert.equal(body('The US will hold a 35% stake, the White House said.'), null)
  assert.match(body('The US will hold a 51% stake.') ?? '', /number/)
  assert.match(body('The deal was signed by Marco Rubio.') ?? '', /name/)
  assert.match(body('The deal was first reported by Hindustan Times.') ?? '', /outlet|name/)
  assert.match(body('See https://example.com') ?? '', /address/)
})

test('headline, section, link and FAQ corrections', () => {
  const r = applyEdits(ART, [
    { field: 'title', find: '', put: 'US to Hold 35% Stake in Venezuela Oil Firm Under Trump Deal' },
    { field: 'section', find: 'world', put: 'State' },
    { field: 'link', find: '/article/nipah-alert', put: '' },
    { field: 'link', find: '/article/budget-2027', put: '' },
    { field: 'faq', find: 'How many people died?', put: '' },
    { field: 'body', find: 'There are also reports of a second suspect.', put: '' },
    { field: 'seoTitle', find: '', put: 'Too short' },
    { field: 'section', find: '', put: 'moon' },
  ], CTX)
  assert.equal(r.article.title, 'US to Hold 35% Stake in Venezuela Oil Firm Under Trump Deal')
  assert.equal(r.article.section, 'state')
  assert.ok(!/nipah|More on this story|budget-2027|second suspect/i.test(r.article.html))
  assert.ok(r.article.html.includes('the accused &quot;admitted&quot;') && r.article.html.includes('article-sources'))
  assert.equal(r.article.faqs.length, 0)
  assert.deepEqual(r.refused.map((x) => x.edit.field), ['seoTitle', 'section'])
  assert.equal(ART.faqs.length, 1)
})

test('the corrections asked for, each once; none when no fault has one', () => {
  const v = (fix: unknown) => readDesk('facts', ART, JSON.stringify({ problems: [{ severity: 'block', quote: 'Seven died in Gurez', what: 'the parts make 19, not 23', fix }], score: 4 }))!
  assert.deepEqual(neededEdits([v(null)]), [])
  assert.deepEqual(neededEdits([readDesk('reader', ART, ok(4))!]), [])
  const e = { field: 'body', find: 'Seven died in Gurez', put: 'Seven of them died in Gurez' }
  assert.deepEqual(neededEdits([v(e), v(e)]), [e])
  assert.deepEqual(reasonsOf([v(e)]), ['facts: the parts make 19, not 23'])
})

test('corrections in an article whose related links stand in the middle', () => {
  const a: DeskArticle = {
    ...ART,
    html: ['<p>The gang fired at police. Eight were held in Noida.</p>', '<h2>More on this story</h2><ul><li><a href="/article/a">A</a> (Delhi)</li><li><a href="/article/b">B</a></li></ul>', '<h2>What happens next</h2>', '<p>A case is registered. It is the first of its kind.</p>', '<h2>What it means</h2>', '<ul><li>Nothing is known.</li></ul>', '<div class="article-sources"><p>Cover</p></div>'].join('\n'),
    faqs: [{ question: 'Who was held in Noida?', answer: 'Eight people were held, all of them confessed.' }],
  }
  const ctx = { material: 'Police alleged the gang fired. Eight held in Noida.', sections: [] }
  const b = (find: string, put: string) => ({ field: 'body' as const, find, put })
  const r = applyEdits(a, [
    b('The gang fired at police.', 'Police alleged the gang fired.'), b('gang fired at police', 'gang allegedly fired'), b('## What happens next', ''),
    // A figure the material does not have: the sentence goes instead.
    b('It is the first of its kind.', 'It is one of 340 such cases.'),
    { field: 'link', find: '/article/b', put: '' },
    b('words that never stood there', 'x'), b('Nothing is known.', ''),
  ], ctx)
  assert.equal(r.article.html.replace(/\n+/g, '\n'), ['<p>Police alleged the gang fired. Eight were held in Noida.</p>', '<h2>More on this story</h2><ul><li><a href="/article/a">A</a> (Delhi)</li></ul>', '<p>A case is registered.</p>', '<div class="article-sources"><p>Cover</p></div>'].join('\n'))
  assert.deepEqual(r.refused.map((x) => x.why), ['words not found'])
  assert.equal(r.applied.length, 5)
})

test('"last year" in the source may be written out as a year, no other year may', () => {
  const a = { ...ART, html: '<p>Funds ran until December of that year.</p>' }
  const run = (put: string) => applyEdits(a, [{ field: 'body', find: 'until December of that year', put }], { material: 'Funds lasted until December last year.', sections: [], today: 'Wednesday 30 December 2026' })
  assert.equal(run('until December 2025').article.html, '<p>Funds ran until December 2025.</p>')
  assert.equal(run('until December 2023').refused.length, 1)
})

test('a figure the source prints with a gap is known; a second reading gets its own list', () => {
  assert.equal(editFault({ field: 'body', find: 'x', put: 'The warning is for areas above 2,200 metres.' }, 'areas situated above 2, 200 metres'), null)
  const p = [{ desk: 'facts' as const, block: true, quote: 'q', what: 'the sum is wrong', fix: null }]
  assert.match(deskPrompt('facts', { material: '', sections: [], today: 'x' }, [], p), /SECOND READING[\s\S]*the sum is wrong/)
})

test('corrections that leave too little stop the article', () => {
  const long = { ...ART, html: `<p>${'word '.repeat(400)}</p>` }
  assert.equal(tooThin(long, { ...ART, html: `<p>${'word '.repeat(200)}</p>` }), true)
  assert.equal(tooThin(long, { ...ART, html: `<p>${'word '.repeat(300)}</p>` }), false)
  assert.equal(tooThin({ ...ART, html: `<p>${'word '.repeat(240)}</p>` }, { ...ART, html: `<p>${'word '.repeat(220)}</p>` }), false)
})

test('the waiting list: one run at a time, three tries, 75 minutes', () => {
  const p: Pending = { id: 7, at: '2027-01-01T00:00:00Z', material: 'm', outlets: [], primaryKind: 'statement', photoCover: true, tries: 0, share: {}, placement: { publishers: 2, wordCount: 700, cover: 'publisher', auditScore: 80 } }
  const at = (min: number) => Date.parse(p.at) + min * 60_000
  assert.deepEqual(parsePending(JSON.stringify(p)), p)
  assert.equal(parsePending('{"id":7}'), null)
  assert.equal(pendingState(p, at(1)), 'ready')
  assert.equal(pendingState({ ...p, claimedAt: p.at }, at(1)), 'busy')
  assert.equal(pendingState({ ...p, claimedAt: p.at }, at(10)), 'ready')
  assert.equal(pendingState({ ...p, tries: MAX_TRIES }, at(1)), 'over')
  assert.equal(pendingState(p, at(80)), 'over')
})

test('the record and the switch', () => {
  const e = { at: '2027-01-01T00:00:00Z', slug: 'a', title: 'A', outcome: 'held' as const, desks: { facts: 4 }, reasons: ['r'], changes: [] }
  assert.deepEqual(parseDeskLog(JSON.stringify(addDeskEntry([e], { ...e, outcome: 'pass' }))).map((x) => x.outcome), ['pass'])
  assert.deepEqual(parseDeskLog('nonsense'), [])
  assert.equal(finalDeskOn(undefined), true)
  assert.equal(finalDeskOn(' OFF '), false)
})
