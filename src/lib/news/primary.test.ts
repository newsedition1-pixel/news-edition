import { test } from 'node:test'
import assert from 'node:assert/strict'
import { documentCandidates, isDocumentLink, officialStatements, primaryAnchor } from './primary'

test('only real document pages on official sites count, not home pages or pictures', () => {
  assert.equal(isDocumentLink('https://pib.gov.in/PressReleasePage.aspx?PRID=2101234'), true)
  assert.equal(isDocumentLink('https://www.allahabadhighcourt.in/calendar/judgment-2026-12.html'), true)
  assert.equal(isDocumentLink('https://www.mha.gov.in/'), false)
  assert.equal(isDocumentLink('https://india.gov.in/index.html'), false)
  assert.equal(isDocumentLink('https://www.sebi.gov.in/logo.png'), false)
  assert.equal(isDocumentLink('https://www.thehindu.com/news/national/article123.ece'), false)
})

test('document candidates: distinct, web pages before PDFs', () => {
  const c = documentCandidates([
    { url: 'https://main.sci.gov.in/supremecourt/2026/123/123_2026_order.pdf', text: 'order' },
    { url: 'https://pib.gov.in/PressReleasePage.aspx?PRID=1', text: 'release' },
    { url: 'https://pib.gov.in/PressReleasePage.aspx?PRID=1#top', text: 'release again' },
  ])
  assert.deepEqual(c.map((x) => x.pdf), [false, true])
})

test('on-record statements: a named official with a quote or an order counts; a horoscope does not', () => {
  const news = 'The Allahabad High Court said in its order on Tuesday that the state must finish the portal. "The delay is unacceptable," the bench observed. Officials said work would resume next week.'
  const st = officialStatements([news])
  assert.ok(st.strong.length >= 1)
  assert.deepEqual(primaryAnchor({ documents: [], reportTexts: [news] })?.kind, 'statement')
  const horoscope = 'Aries will find new career prospects today. Taurus should avoid arguments at home. Gemini may travel for work this week.'
  assert.equal(primaryAnchor({ documents: [], reportTexts: [horoscope] }), null)
  assert.equal(primaryAnchor({ documents: [{ url: 'u', host: 'pib.gov.in', title: 't', text: 'x', wordCount: 200 }], reportTexts: [horoscope] })?.kind, 'document')
})

test('a named person quoted in their own words counts as on the record', () => {
  const text = 'Devendra Fadnavis said, "Air India will move its main hub back to Mumbai." He added that "talks are complete and the shift starts in March."'
  assert.equal(primaryAnchor({ documents: [], reportTexts: [text] })?.kind, 'statement')
})
