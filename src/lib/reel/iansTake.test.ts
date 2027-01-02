import test from 'node:test'
import assert from 'node:assert/strict'
import { checkContext, checkTake, namedHeadline, takePrompt } from './iansTake'

const pieces = [
  { start: 0, end: 5, text: 'जो भी राष्ट्रवादी मुसलमान हैं वो हमेशा' },
  { start: 5, end: 10, text: 'अखिलेश यादव ने अपने पिता को हटाकर शासन प्राप्त किया।' },
  { start: 10, end: 15, text: 'औरंगजेब और अखिलेश यादव में कोई अंतर नहीं है।' },
  { start: 15, end: 20, text: 'और' },
]

test('a complete statement with a spoken quote is taken', () => {
  assert.deepEqual(checkTake({ ok: true, from: 2, to: 3, headline: 'हिमंता सरमा: “औरंगजेब और अखिलेश में कोई अंतर नहीं”' }, pieces, 12), { take: { start: 5, end: 15, headline: 'हिमंता सरमा: “औरंगजेब और अखिलेश में कोई अंतर नहीं”', loose: { start: false, end: false }, segments: pieces.slice(1, 3) } })
})

test('no statement, an unspoken quote, a bad range or an agency name are refused', () => {
  const why = (raw: unknown, max = 12) => 'why' in checkTake(raw, pieces, max)
  assert.ok(why({ ok: false, why: 'names only' }))
  assert.ok(why({ ok: true, from: 2, to: 3, headline: 'सरमा: “मुगल को धक्का देकर निकालना है”' }))
  assert.ok(why({ ok: true, from: 3, to: 9, headline: 'हिमंता सरमा का बयान' }))
  assert.ok(why({ ok: true, from: 1, to: 4, headline: 'हिमंता सरमा का बयान' }))
  assert.ok(why({ ok: true, from: 2, to: 2, headline: 'IANS से हिमंता सरमा का बयान' }))
  assert.ok(why(null))
})

test('the prompt numbers the pieces and names the limit', () => {
  const p = takePrompt('शीर्षक', 'x', pieces, 12)
  assert.match(p.user, /2 \[5\.0-10\.0 s\]/)
  assert.match(p.system, /at most 12 seconds/)
})

test('a take that starts and ends inside a piece is cut there, words and all', () => {
  const list = [
    { start: 0, end: 5, text: 'क्या कहेंगे आप? देखिए यह सरकार किसानों की' },
    { start: 5, end: 10, text: 'सरकार है और रहेगी। अब दूसरा सवाल यह' },
  ]
  const r = checkTake({ ok: true, from: 1, to: 2, first: 'देखिए यह सरकार', last: 'है और रहेगी', headline: 'मंत्री: “यह सरकार किसानों की सरकार है”' }, list, 12)
  assert.ok('take' in r)
  assert.deepEqual(r.take.loose, { start: true, end: true })
  assert.deepEqual(r.take.segments.map((s) => s.text), ['देखिए यह सरकार किसानों की', 'सरकार है और रहेगी'])
  assert.ok(r.take.start > 1 && r.take.start < 3.5 && r.take.end > 6 && r.take.end < 9, JSON.stringify(r.take))
  // Words that only the cut-away part says may not be quoted.
  assert.ok('why' in checkTake({ ok: true, from: 1, to: 2, first: 'देखिए यह सरकार', last: 'है और रहेगी', headline: 'मंत्री: “अब दूसरा सवाल”' }, list, 12))
})

test('first and last words that are not in the pieces leave the whole pieces', () => {
  const r = checkTake({ ok: true, from: 2, to: 3, first: 'कुछ और', last: 'नहीं मिला', headline: 'हिमंता सरमा का बयान' }, pieces, 12)
  assert.ok('take' in r && r.take.start === 5 && r.take.end === 15 && !r.take.loose.start && !r.take.loose.end)
})

test('a single Reel: the prompt asks for a headline that names whom it is about, and for the background', () => {
  const p = takePrompt('शीर्षक', 'x', pieces, 45, true)
  assert.match(p.system, /at most 75 characters/)
  assert.match(p.system, /must know whom or what/)
  assert.match(p.system, /"context": "\.\.\.", "speaker": "\.\.\."\}/)
  const pkg = takePrompt('शीर्षक', 'x', pieces, 12)
  assert.match(pkg.system, /at most 60 characters/)
  assert.ok(!pkg.system.includes('context'))
})

test('the background sentence stands on the agency text, or is left out', () => {
  const text = 'बाराबंकी, उत्तर प्रदेश: असम के मुख्यमंत्री हिमंत बिस्वा सरमा ने आजम खान पर तंज कसते हुए कहा था कि उनका स्थायी ठिकाना जेल है। अब इस पर सपा नेता अरविंद सिंह गोप ने पलटवार किया है।'
  const good = 'आजम खान पर असम के मुख्यमंत्री हिमंत बिस्वा सरमा के तंज पर सपा नेता अरविंद सिंह गोप ने बाराबंकी में पलटवार किया'
  assert.equal(checkContext(good, text), `${good}।`)
  assert.equal(checkContext(`${good} 2027`, text), '')
  assert.equal(checkContext('IANS के मुताबिक सपा नेता अरविंद सिंह गोप ने पलटवार किया है', text), '')
  assert.equal(checkContext('दिल्ली में आज मौसम बहुत ठंडा रहेगा और कोहरा छाया रहेगा', text), '')
  assert.equal(checkContext('', text), '')
  assert.equal(checkContext(undefined, text), '')
})

test('the agency file name is given only when it names the speaker', () => {
  const p = takePrompt('यह अमेरिका की दादागिरी चल रही है', 'x', pieces, 45, true, 'imran masood on iran')
  assert.match(p.user, /Agency file name: imran masood on iran/)
  assert.match(p.system, /never a post or party that no text gives/)
  assert.ok(!/file name/i.test(takePrompt('शीर्षक', 'x', pieces, 45, true).system))
})

test('a name stands before the quote only when it is a real person; a phrase never does', () => {
  const q = '“अमेरिका की दादागिरी चल रही है”'
  const iran = 'यह अमेरिका की दादागिरी चल रही है। दिल्ली: अमेरिका और इजरायल के ईरान पर हमले को लेकर बयान।'
  const bare = `${q}, ईरान पर हमले पर बयान`
  for (const speaker of [undefined, '', 'हमले पर', 'ईरान पर हमले पर']) assert.equal(namedHeadline(`ईरान पर हमले पर: ${q}`, speaker, iran), bare)
  assert.equal(namedHeadline(`ईरान: ${q}`, 'ईरान', iran), q)
  // A name that only the file gives, and one that nothing gives.
  assert.equal(namedHeadline(`इमरान मसूद: ${q}`, 'इमरान मसूद', iran, 'imran masood on iran'), `इमरान मसूद: ${q}`)
  assert.equal(namedHeadline(`इमरान मसूद: ${q}`, 'इमरान मसूद', iran), q)
  const maurya = 'लखनऊ: यूपी के उपमुख्यमंत्री केशव प्रसाद मौर्य ने राहुल गांधी के दौरे पर कहा। मायावती ने जवाब दिया।'
  assert.equal(namedHeadline(`केशव प्रसाद मौर्य: ${q}`, 'केशव प्रसाद मौर्य', maurya), `केशव प्रसाद मौर्य: ${q}`)
  assert.equal(namedHeadline(`राहुल गांधी पर केशव प्रसाद मौर्य: ${q}`, undefined, maurya), `राहुल गांधी पर केशव प्रसाद मौर्य: ${q}`)
  assert.equal(namedHeadline(`केशव मौर्य: ${q}`, 'केशव प्रसाद मौर्य', maurya), `केशव मौर्य: ${q}`)
  assert.equal(namedHeadline(`मायावती: ${q}`, 'मायावती', maurya), `मायावती: ${q}`)
  assert.equal(namedHeadline('एयरपोर्ट पर दिखे रोहित शर्मा', '', ''), 'एयरपोर्ट पर दिखे रोहित शर्मा')
})
