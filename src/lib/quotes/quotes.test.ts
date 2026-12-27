import test from 'node:test'
import assert from 'node:assert/strict'
import {
  orgSpeakerIssue, quietReason, quoteQuiet, cleanSpeakerName, isCreditLine, xCaption, xWeight,
  addQuoteEntry, alreadyCarded, blockedReason, budgetReason, buildCaption, candidateScore, cardId, checkQuote, hindiDate, nameTag,
  parseExtracted, pickCandidates, quoteDailyCap, quoteIgMax, quoteMinGapMs, nextFormat, roleIssue, type FeedEntry, type QuoteLogEntry,
} from './quotes'

const NOW = Date.parse('2026-12-22T15:00:00Z')
const REPORT = 'लखनऊ। समाजवादी पार्टी के अध्यक्ष अखिलेश यादव ने शुक्रवार को कहा कि 2027 में होने वाला विधानसभा चुनाव केवल उत्तर प्रदेश ही नहीं, बल्कि पूरे देश का भविष्य तय करेगा। उन्होंने कहा कि उनकी पार्टी तैयार है। सपा प्रमुख ने कहा, "भाजपा सरकार जनता को कर्ज में डुबो रही है।" '

test('words after "ने कहा कि" in the report pass', () => {
  assert.deepEqual(checkQuote({ quote: '2027 में होने वाला विधानसभा चुनाव केवल उत्तर प्रदेश ही नहीं, बल्कि पूरे देश का भविष्य तय करेगा।', speaker: 'अखिलेश यादव', role: 'सपा अध्यक्ष', text: REPORT }), [])
})

test('words in quotation marks pass', () => {
  assert.deepEqual(checkQuote({ quote: 'भाजपा सरकार जनता को कर्ज में डुबो रही है।', speaker: 'अखिलेश यादव', role: 'सपा अध्यक्ष', text: REPORT }), [])
})

test('reworded or translated words fail', () => {
  const issues = checkQuote({ quote: 'यूपी का चुनाव देश का भविष्य तय करेगा', speaker: 'अखिलेश यादव', role: 'सपा अध्यक्ष', text: REPORT })
  assert.ok(issues.some((i) => i.includes('word for word')))
})

test("the reporter's third-person clause fails", () => {
  const issues = checkQuote({ quote: 'उनकी पार्टी तैयार है', speaker: 'अखिलेश यादव', role: 'सपा अध्यक्ष', text: REPORT })
  assert.ok(issues.some((i) => i.includes('third person')))
})

test('words that the report does not give as said fail', () => {
  const issues = checkQuote({ quote: 'समाजवादी पार्टी के अध्यक्ष अखिलेश यादव', speaker: 'अखिलेश यादव', role: 'सपा अध्यक्ष', text: REPORT })
  assert.ok(issues.some((i) => i.includes("speaker's")))
})

test('a speaker the report does not name fails', () => {
  const issues = checkQuote({ quote: 'भाजपा सरकार जनता को कर्ज में डुबो रही है।', speaker: 'मायावती', role: 'बसपा प्रमुख', text: REPORT })
  assert.ok(issues.some((i) => i.includes('not named')))
})

test('religion, caste and violence are blocked', () => {
  assert.ok(blockedReason('मुस्लिम वोट बैंक की राजनीति'))
  assert.ok(blockedReason('दलित समाज'))
  assert.ok(blockedReason('गोली मार दो'))
  assert.equal(blockedReason('अनुराग ठाकुर ने कहा कि बजट अच्छा है'), null)
  assert.equal(blockedReason('अखिलेश यादव ने कहा'), null)
})

test('the role must use a post the report uses', () => {
  assert.equal(roleIssue('सपा अध्यक्ष', REPORT), null)
  assert.ok(roleIssue('केंद्रीय मंत्री', REPORT))
})

const entry = (over: Partial<FeedEntry>): FeedEntry => ({ title: 'अखिलेश यादव ने भाजपा पर साधा निशाना', link: 'https://x.in/a', summary: '', publishedAt: '2026-12-22T14:00:00Z', feed: 'f', ...over })

test('fresh statement headlines about public figures are candidates, UP elections first', () => {
  assert.ok(candidateScore(entry({}), NOW) !== null)
  assert.equal(candidateScore(entry({ publishedAt: '2026-12-22T11:30:00Z' }), NOW), null, 'older than 3 hours')
  assert.equal(candidateScore(entry({ title: 'आज का राशिफल: मेष राशि वालों को लाभ' }), NOW), null)
  assert.equal(candidateScore(entry({ title: 'सड़क हादसे में पांच की मौत' }), NOW), null)
  const up = candidateScore(entry({ title: 'यूपी चुनाव: अखिलेश यादव ने कहा, भाजपा हारेगी' }), NOW)!
  const plain = candidateScore(entry({ title: 'राहुल गांधी ने कहा, सरकार जवाब दे' }), NOW)!
  assert.ok(up > plain)
})

test('a report already carded is not picked again', () => {
  const log: QuoteLogEntry[] = [{ id: 'a', link: 'https://x.in/a', speaker: 'x', quote: 'y', at: '2026-12-22T14:30:00Z' }]
  assert.equal(pickCandidates([entry({})], log, NOW).length, 0)
  assert.equal(pickCandidates([entry({ link: 'https://x.in/b' })], log, NOW).length, 1)
})

test('daily cap and repeats', () => {
  const log: QuoteLogEntry[] = []
  let l = log
  for (let i = 0; i < 4; i++) l = addQuoteEntry(l, { id: `i${i}`, link: `l${i}`, speaker: `s${i}`, quote: `q${i}`, at: '2026-12-22T10:00:00Z' })
  assert.ok(budgetReason(l, NOW, 4))
  assert.equal(budgetReason(l, NOW, 5), null)
  assert.ok(budgetReason([], NOW, 0))
  assert.ok(budgetReason(l, Date.parse('2026-12-22T10:30:00Z'), 20, 45 * 60_000), 'within 45 minutes of the last card')
  assert.equal(budgetReason(l, NOW, 20, 45 * 60_000), null)
  assert.ok(!alreadyCarded(l, 's1', 'new words', NOW), 'same speaker after an hour is fine')
  assert.ok(alreadyCarded(addQuoteEntry(l, { id: 'n', link: 'n', speaker: 's9', quote: 'x', at: '2026-12-22T14:30:00Z' }), 's9', 'new words', NOW), 'same speaker within the hour')
  assert.ok(alreadyCarded(l, 'other', 'q2', NOW), 'same words')
  assert.ok(!alreadyCarded(l, 'other', 'new words', NOW))
  assert.equal(quoteDailyCap(undefined), 20)
  assert.equal(quoteDailyCap('6'), 6)
  assert.equal(quoteDailyCap('999'), 20)
  assert.equal(quoteMinGapMs(undefined), 40 * 60_000)
  assert.equal(quoteIgMax(undefined), 44)
  assert.equal(quoteIgMax('48'), 48)
  assert.equal(quoteIgMax('80'), 44)
})

test('caption names no outlet and carries the credit', () => {
  const c = buildCaption({ quote: 'चुनाव देश का भविष्य तय करेगा।', name: 'अखिलेश यादव', nameEn: 'Akhilesh Yadav', role: 'सपा अध्यक्ष', context: 'Uttar Pradesh assembly election 2027', photoCredit: 'फ़ोटो: X (CC BY-SA 3.0), Wikimedia Commons' })
  assert.ok(c.startsWith('“चुनाव देश का भविष्य तय करेगा।”'))
  assert.ok(c.includes('— अखिलेश यादव, सपा अध्यक्ष'))
  assert.ok(c.includes('#AkhileshYadav'))
  assert.ok(c.includes('#UPElection2027'))
  assert.ok(c.endsWith('Wikimedia Commons'))
  assert.equal(nameTag('Om Prakash Rajbhar'), '#OmPrakashRajbhar')
})

test('model answer parsing, ids and dates', () => {
  assert.equal(parseExtracted({ found: false }), null)
  const e = parseExtracted({ found: true, quote: 'क ख ग', speaker_hi: 'नाम', speaker_en: 'Name', role_hi: 'मंत्री', context: 'c' })
  assert.equal(e?.speakerEn, 'Name')
  assert.match(cardId('कुछ शब्द', NOW), /^2026-12-22-[a-z0-9]+$/)
  assert.equal(hindiDate(NOW), '22 दिसंबर 2026')
})

test('reports read without a usable statement are not read again for a day', async () => {
  const { parseRejected } = await import('./quotes')
  const rej = parseRejected(JSON.stringify([{ link: 'https://x.in/b', at: '2026-12-22T14:00:00Z' }, { link: 'https://x.in/old', at: '2026-12-20T14:00:00Z' }]), NOW)
  assert.deepEqual(rej.map((r) => r.link), ['https://x.in/b'])
  assert.equal(pickCandidates([entry({ link: 'https://x.in/b' })], [], NOW, 8, rej.map((r) => r.link)).length, 0)
})

test('one statement, one format: about 7 Reels to 3 posters', () => {
  let log: QuoteLogEntry[] = []
  const seq: string[] = []
  for (let i = 0; i < 20; i++) {
    const f = nextFormat(log, NOW)
    seq.push(f)
    log = addQuoteEntry(log, { id: `c${i}`, link: `l${i}`, speaker: `s${i}`, quote: `q${i}`, at: new Date(NOW - (20 - i) * 60_000).toISOString(), format: f })
  }
  assert.equal(seq.filter((f) => f === 'poster').length, 6)
  assert.equal(seq.filter((f) => f === 'reel').length, 14)
  assert.deepEqual(seq.slice(0, 4), ['reel', 'reel', 'reel', 'poster'])
})

test('a group of ordinary people quoted in a report does not make a card', () => {
  const text = 'योजना से लाभ मिला है। लाभार्थी नीलम, प्रियंका, सिमरन ने कहा कि योजना से हमें बहुत फायदा हुआ है।'
  const issues = checkQuote({ quote: 'योजना से हमें बहुत फायदा हुआ है।', speaker: 'नीलम, प्रियंका, सिमरन', role: 'योजना लाभार्थी महिलाएं', text })
  assert.ok(issues.some((i) => i.includes('more than one speaker')))
  assert.ok(issues.some((i) => i.includes('public figure')))
})

test('xCaption drops the site address and the photo credit, and fits 280', () => {
  const cap = buildCaption({ quote: 'जनता सब देख रही है और समय आने पर जवाब देगी', name: 'अखिलेश यादव', nameEn: 'Akhilesh Yadav', role: 'सपा अध्यक्ष', context: 'UP' }) + '\n\nफ़ोटो: Bollywood Hungama (CC BY 3.0), Wikimedia Commons'
  const x = xCaption(cap)
  assert.ok(!/newsedition\.in/.test(x))
  assert.ok(x.includes('“जनता सब देख रही है और समय आने पर जवाब देगी”'))
  assert.ok(x.includes('— अखिलेश यादव, सपा अध्यक्ष'))
  assert.ok(!/फ़ोटो|Bollywood Hungama|Wikimedia|CC BY/.test(x), 'no photo credit on X')
  assert.ok(!/\n\s*$/.test(x), 'no trailing blank line where the credit was')
  assert.ok(xWeight(x) <= 280)
  const long = buildCaption({ quote: 'क'.repeat(170), name: 'नाम '.repeat(5), nameEn: 'Some Leader', role: 'केंद्रीय मंत्री' }) + '\n\nफ़ोटो: ' + 'A'.repeat(80) + ' (CC BY-SA 4.0), Wikimedia Commons'
  const lx = xCaption(long)
  assert.ok(xWeight(lx) <= 280)
  assert.ok(!lx.includes('Wikimedia Commons'))
  assert.ok(lx.includes('क'.repeat(170)), 'with the credit gone the whole quote fits')
  assert.ok(!/example\.com/.test(xCaption('“a”\n— b, c\n\n#NewsEdition\n\nफ़ोटो: user example.com (CC0), Wikimedia Commons')))
})

test('isCreditLine finds every way a credit is written, and leaves the statement and the speaker alone', () => {
  for (const l of ['फ़ोटो: X (CC BY 3.0), Wikimedia Commons', 'फोटो: X', 'Photo: Bollywood Hungama', 'photo credit: X', 'Image: X', 'Credit: X', 'Courtesy X', 'Cover image: courtesy X.']) {
    assert.ok(isCreditLine(l), l)
  }
  for (const l of ['“जनता सब देख रही है”', '— अखिलेश यादव, सपा अध्यक्ष', '#NewsEdition #HindiNews', 'Photography is his hobby, he said']) {
    assert.ok(!isCreditLine(l), l)
  }
})

test('cleanSpeakerName drops a post in front of the name', () => {
  assert.equal(cleanSpeakerName('प्रधानमंत्री नरेंद्र मोदी'), 'नरेंद्र मोदी')
  assert.equal(cleanSpeakerName('केंद्रीय मंत्री अश्विनी वैष्णव'), 'अश्विनी वैष्णव')
  assert.equal(cleanSpeakerName('PM Narendra Modi'), 'Narendra Modi')
  assert.equal(cleanSpeakerName('Chief Minister Yogi Adityanath'), 'Yogi Adityanath')
  assert.equal(cleanSpeakerName('अखिलेश यादव'), 'अखिलेश यादव')
  assert.equal(cleanSpeakerName('मोदी'), 'मोदी')
})

test('no cards from 11 PM to 7 AM IST', () => {
  const q = quoteQuiet(undefined)
  const at = (ist: string) => Date.parse(`2026-12-23T${ist}:00+05:30`)
  assert.ok(quietReason(at('23:10'), q))
  assert.ok(quietReason(at('02:52'), q))
  assert.ok(quietReason(at('06:59'), q))
  assert.equal(quietReason(at('07:00'), q), null)
  assert.equal(quietReason(at('22:59'), q), null)
  assert.equal(quietReason(at('03:00'), quoteQuiet('off')), null)
  assert.ok(quietReason(at('01:00'), quoteQuiet('0-6')))
  assert.equal(quietReason(at('07:00'), quoteQuiet('0-6')), null)
})

test('a party or office is not a speaker', () => {
  assert.ok(orgSpeakerIssue('आप पंजाब', 'AAP Punjab'))
  assert.ok(orgSpeakerIssue('उत्तर प्रदेश सरकार', 'UP Government'))
  assert.ok(orgSpeakerIssue('भाजपा', 'BJP'))
  assert.equal(orgSpeakerIssue('अखिलेश यादव', 'Akhilesh Yadav'), null)
  assert.equal(orgSpeakerIssue('आपा शर्मा', 'Apa Sharma'), null)
  assert.equal(orgSpeakerIssue('सपना चौधरी', 'Sapna Choudhary'), null)
})
