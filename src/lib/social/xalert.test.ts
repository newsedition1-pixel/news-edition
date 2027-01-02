import test from 'node:test'
import assert from 'node:assert/strict'
import {
  ALERT_DAILY_CAP_DEFAULT, alertDailyCap, alertMinSources, alertKeyOf, alertLinkText, alertsToday, alertTweetText, buildAlertPrompt, checkAlertLine, cleanAlertTags,
  checkHindiLine, isAlerted, matchAlertForArticle, mentionedOutlets, parseAlertRecord, writeAlertLine, type AlertInput, type AlertRecord,
} from './xalert'
import { weightedLength, X_LIMIT } from './compose'

const NAMES = ['The Hindu', 'NDTV', 'BBC News', 'Al Jazeera', 'Scroll.in']

const blast: AlertInput = {
  reports: [
    { title: 'Seven killed, over 90 injured in explosion at school in Kabul', summary: 'An explosion tore through a school in the Afghan capital on Saturday morning, officials said.' },
    { title: 'Blast at Kabul school leaves 7 dead and more than 90 hurt', summary: 'Hospitals in Kabul received dozens of wounded children after the blast, the health ministry said.' },
  ],
}
const GOOD = 'A blast at a school in Kabul has killed 7 people and injured over 90, officials said.'

test('a plain, grounded line passes', () => {
  assert.deepEqual(checkAlertLine(GOOD, blast, NAMES), [])
})

test('an outlet or agency is never named', () => {
  assert.deepEqual(mentionedOutlets('NDTV says 7 people died', NAMES), ['NDTV'])
  assert.deepEqual(mentionedOutlets('Reuters reports a blast in Kabul', NAMES), ['Reuters'])
  assert.deepEqual(mentionedOutlets('A man named Ani Kumar was hurt', NAMES), [])
  const issues = checkAlertLine('According to The Hindu, a blast at a school in Kabul killed 7 and injured over 90 people.', blast, NAMES)
  assert.ok(issues.some((i) => /names a news outlet/.test(i)), issues.join(' | '))
})

test('a number that only one report gives is refused, a number both give is fine', () => {
  const issues = checkAlertLine('A blast at a school in Kabul has killed 12 people and injured over 90, officials said.', blast, NAMES)
  assert.ok(issues.some((i) => /not given by at least two reports: 12/.test(i)), issues.join(' | '))
  const oneSided: AlertInput = { reports: [blast.reports[0], { title: 'Blast at Kabul school: hospitals overwhelmed', summary: 'Dozens of wounded children were brought in.' }] }
  assert.ok(checkAlertLine(GOOD, oneSided, NAMES).some((i) => /not given by at least two reports/.test(i)))
})

test('spelled-out and digit numbers count as the same number', () => {
  assert.deepEqual(checkAlertLine('Seven people were killed and over 90 injured when an explosion hit a school in Kabul, officials said.', blast, NAMES), [])
})

test('a name that is in no report is refused', () => {
  const issues = checkAlertLine('A blast at a school in Kabul has killed 7 people and injured over 90, said Taliban spokesman Mujahid.', blast, NAMES)
  assert.ok(issues.some((i) => /not in the reports: .*Taliban/.test(i)), issues.join(' | '))
})

test('a strong word must be used by two reports', () => {
  const issues = checkAlertLine('A terror attack at a school in Kabul has killed 7 people and injured over 90, officials said.', blast, NAMES)
  assert.ok(issues.some((i) => /strong words/.test(i) && /terror/.test(i)), issues.join(' | '))
  const both: AlertInput = {
    reports: [
      { title: 'Terror attack at Kabul school kills 7, injures over 90', summary: 'Officials called it a terror attack.' },
      { title: 'Kabul school hit by terror attack, 7 dead, over 90 hurt', summary: 'The terror attack struck in the morning.' },
    ],
  }
  assert.deepEqual(checkAlertLine('A terror attack at a school in Kabul has killed 7 people and injured over 90, officials said.', both, NAMES), [])
})

test('copying a report, wrong length, clickbait, shouting and "Breaking" are refused', () => {
  const copied = checkAlertLine('An explosion tore through a school in the Afghan capital on Saturday morning, officials said.', blast, NAMES)
  assert.ok(copied.some((i) => /copies a run/.test(i)), copied.join(' | '))
  assert.ok(checkAlertLine('Blast at school', blast, NAMES).some((i) => /characters/.test(i)))
  assert.ok(checkAlertLine('Shocking blast at a school in Kabul has killed 7 people and injured over 90, officials said.', blast, NAMES).some((i) => /clickbait/.test(i)))
  assert.ok(checkAlertLine('A blast at a school in Kabul has killed 7 people and injured over 90, officials said!', blast, NAMES).some((i) => /exclamation/.test(i)))
  assert.ok(checkAlertLine('Breaking: a blast at a school in Kabul has killed 7 people and injured over 90, officials said.', blast, NAMES).some((i) => /Breaking/.test(i)))
})

test('the prompt carries the reports and no outlet name', () => {
  const p = buildAlertPrompt(blast)
  assert.match(p.user, /Report 1: Seven killed/)
  assert.match(p.user, /Report 2: Blast at Kabul school/)
  assert.doesNotMatch(p.user, /NDTV|BBC|Hindu/)
  assert.match(p.system, /at least two reports/)
})

test('writeAlertLine: first answer bad, second good', async () => {
  const answers = [JSON.stringify({ line: 'A blast at a school in Kabul has killed 12 people and injured over 90, officials said.' }), JSON.stringify({ line: GOOD })]
  let calls = 0
  const out = await writeAlertLine(async () => answers[calls++], blast, NAMES)
  assert.equal(calls, 2)
  assert.equal(out.line, GOOD)
})

test('writeAlertLine: gives up after two bad answers, on null, on no key and on no report', async () => {
  const bad = JSON.stringify({ line: 'According to The Hindu, a blast at a school in Kabul killed 7 and injured over 90 people.' })
  const out = await writeAlertLine(async () => bad, blast, NAMES)
  assert.equal(out.line, null)
  assert.ok(out.issues.length > 0)
  assert.equal((await writeAlertLine(async () => JSON.stringify({ line: null }), blast, NAMES)).line, null)
  assert.equal((await writeAlertLine(async () => null, blast, NAMES)).line, null)
  assert.equal((await writeAlertLine(async () => JSON.stringify({ line: GOOD }), { reports: [] }, NAMES)).line, null)
})

test('one source is enough since 18 Dec 2026 (owner: no waiting for a second source); its own numbers and words count', async () => {
  const one: AlertInput = { reports: [blast.reports[0]] }
  assert.equal((await writeAlertLine(async () => JSON.stringify({ line: GOOD }), one, NAMES)).line, GOOD)
  const issues = checkAlertLine('A blast at a school in Kabul has killed 12 people, officials said on Saturday morning.', one, NAMES)
  assert.ok(issues.some((i) => /not given by the report: 12/.test(i)))
  assert.equal(alertMinSources(undefined), 1)
  assert.equal(alertMinSources('2'), 2)
  assert.equal(alertMinSources('9'), 1)
})

test('the alert text carries the prefix and fits a tweet', () => {
  assert.equal(alertTweetText(GOOD), `BREAKING: ${GOOD}`)
  assert.ok(weightedLength(alertTweetText('x'.repeat(220))) <= X_LIMIT)
})

test('the alert text carries its hashtags on a line of their own, and drops the last one first when it is too long', () => {
  assert.equal(alertTweetText(GOOD, ['#Kabul', '#KabulSchool', '#NewsEdition']), `BREAKING: ${GOOD}\n\n#Kabul #KabulSchool #NewsEdition`)
  const long = 'y'.repeat(220)
  const tight = alertTweetText(long, ['#Kabul', '#NewsEdition'])
  assert.ok(weightedLength(tight) <= X_LIMIT)
  // 10 + 220 + 2 + "#Kabul #NewsEdition" (19) = 251: both fit; with a long first tag only part of the list does.
  assert.equal(tight, `BREAKING: ${long}\n\n#Kabul #NewsEdition`)
  const cramped = alertTweetText('z'.repeat(220), ['#AVeryLongKeywordTagHere', '#AnotherLongKeywordTag', '#NewsEdition'])
  assert.ok(weightedLength(cramped) <= X_LIMIT)
  assert.ok(cramped.startsWith(`BREAKING: ${'z'.repeat(220)}`))
  assert.equal(alertTweetText(GOOD, []), `BREAKING: ${GOOD}`)
})

test('the writer is asked for keywords, and its keywords come back checked', async () => {
  const p = buildAlertPrompt(blast)
  assert.match(p.system, /"tags": string\[\]/)
  assert.match(p.system, /first words/)
  const ok = JSON.stringify({ line: GOOD, tags: ['Kabul', 'Kabul school', 'NASA', '#Afghan', 'BBC News', 'Terror attack'] })
  const out = await writeAlertLine(async () => ok, blast, NAMES)
  assert.equal(out.line, GOOD)
  // "NASA" is not in the reports, "BBC News" is an outlet, "Terror attack" is a strong word the line does not use.
  assert.deepEqual(out.tags, ['Kabul', 'Kabul school', 'Afghan'])
})

test('a missing or broken tags field never costs the alert', async () => {
  assert.deepEqual((await writeAlertLine(async () => JSON.stringify({ line: GOOD }), blast, NAMES)).tags, [])
  assert.deepEqual((await writeAlertLine(async () => JSON.stringify({ line: GOOD, tags: 'Kabul' }), blast, NAMES)).tags, [])
  assert.deepEqual((await writeAlertLine(async () => JSON.stringify({ line: GOOD, tags: [3, null, {}] }), blast, NAMES)).tags, [])
})

test('keywords: only words of the reports, at most three words each and three keywords, no duplicates, no outlets', () => {
  assert.deepEqual(cleanAlertTags(['Kabul', 'kabul', 'Kabul school', 'Afghan capital', 'health ministry'], blast, GOOD, NAMES), ['Kabul', 'Kabul school', 'Afghan capital'])
  assert.deepEqual(cleanAlertTags(['hospitals in Kabul received dozens'], blast, GOOD, NAMES), [])
  assert.deepEqual(cleanAlertTags(['Scroll.in'], blast, GOOD, NAMES), [])
  assert.deepEqual(cleanAlertTags(undefined, blast, GOOD, NAMES), [])
})

test('the link reply: fact line plus link, or the title plus link, always inside a tweet', () => {
  const url = 'https://newsedition.in/article/blast-at-kabul-school'
  assert.equal(alertLinkText('The health ministry said hospitals are treating dozens of children.', 'Blast at Kabul school', url), `The health ministry said hospitals are treating dozens of children.\n\nFull report: ${url}`)
  assert.equal(alertLinkText(null, 'Blast at Kabul school', url), `Blast at Kabul school\n\nFull report: ${url}`)
  assert.ok(weightedLength(alertLinkText('y'.repeat(400), 'Title', url)) <= X_LIMIT)
})

test('the link reply carries the article hashtags, fewer or none when the tweet would be too long', () => {
  const url = 'https://newsedition.in/article/blast-at-kabul-school'
  const fact = 'The health ministry said hospitals are treating dozens of children.'
  assert.equal(alertLinkText(fact, 'Blast at Kabul school', url, ['#Kabul', '#NewsEdition']), `${fact}\n\nFull report: ${url}\n\n#Kabul #NewsEdition`)
  assert.equal(alertLinkText(null, 'Blast at Kabul school', url, ['#Kabul']), `Blast at Kabul school\n\nFull report: ${url}\n\n#Kabul`)
  const crowded = alertLinkText('y'.repeat(190), 'Title', url, ['#Kabul', '#NewsEdition'])
  assert.ok(weightedLength(crowded) <= X_LIMIT)
  assert.ok(crowded.includes(`Full report: ${url}`))
  const huge = alertLinkText('y'.repeat(400), 'Title', url, ['#Kabul', '#NewsEdition'])
  assert.equal(huge, `Full report: ${url}\n\n#Kabul #NewsEdition`)
})

const rec = (over: Partial<AlertRecord> = {}): AlertRecord => ({
  at: '2026-11-28T10:00:00.000Z', dry: false, status: 'sent', titles: ['Seven killed, over 90 injured in explosion at school in Kabul', 'Blast at Kabul school leaves 7 dead'], tweetId: '111', ...over,
})

test('the key is stable for a story and differs between real and preview', () => {
  assert.equal(alertKeyOf('Seven killed in explosion at Kabul school', false), alertKeyOf('seven killed in explosion at kabul school!', false))
  assert.notEqual(alertKeyOf('Seven killed in explosion at Kabul school', false), alertKeyOf('Seven killed in explosion at Kabul school', true))
  assert.notEqual(alertKeyOf('Seven killed in explosion at Kabul school', false), alertKeyOf('Flood kills dozens in Kerala', false))
  assert.match(alertKeyOf('anything here', false), /^xAlert:[0-9a-f]{8}$/)
  assert.match(alertKeyOf('anything here', true), /^xAlertDry:[0-9a-f]{8}$/)
})

test('a story is alerted once: later headlines of the same story are recognised', () => {
  const records = [rec()]
  assert.equal(isAlerted(records, ['Kabul school blast: 7 dead, over 90 hurt'], false), true)
  assert.equal(isAlerted(records, ['Flood kills dozens in Kerala, rescue under way'], false), false)
  // a preview alert does not block a real one
  assert.equal(isAlerted([rec({ dry: true })], ['Kabul school blast: 7 dead, over 90 hurt'], false), false)
})

test('alerts are counted per Indian day, real and preview apart', () => {
  const now = new Date('2026-11-28T12:00:00Z')
  const records = [rec(), rec({ at: '2026-11-28T05:00:00.000Z' }), rec({ at: '2026-11-27T05:00:00.000Z' }), rec({ status: 'failed' }), rec({ dry: true })]
  assert.equal(alertsToday(records, now, false), 2)
  assert.equal(alertsToday(records, now, true), 1)
})

test('the article finds its alert: same story, sent, not yet linked, recent', () => {
  const article = { title: 'Seven killed as blast hits school in Kabul', excerpt: 'More than 90 were injured in the blast at the Kabul school.', tags: ['Kabul', 'blast'] }
  const now = new Date('2026-11-28T11:00:00Z')
  const a = { key: 'xAlert:aaaaaaaa', rec: rec() }
  assert.equal(matchAlertForArticle([a], article, now), a)
  assert.equal(matchAlertForArticle([{ key: 'k', rec: rec({ linkTweetId: '222' }) }], article, now), null)
  assert.equal(matchAlertForArticle([{ key: 'k', rec: rec({ status: 'failed' }) }], article, now), null)
  assert.equal(matchAlertForArticle([{ key: 'k', rec: rec({ dry: true }) }], article, now), null)
  assert.equal(matchAlertForArticle([{ key: 'k', rec: rec({ at: '2026-11-27T10:00:00.000Z' }) }], article, now), null)
  assert.equal(matchAlertForArticle([a], { title: 'RBI keeps repo rate unchanged', excerpt: null, tags: [] }, now), null)
})

test('the stored record is read back, and junk is refused', () => {
  const r = rec()
  assert.deepEqual(parseAlertRecord(JSON.stringify(r)), r)
  assert.equal(parseAlertRecord(null), null)
  assert.equal(parseAlertRecord('not json'), null)
  assert.equal(parseAlertRecord(JSON.stringify({ at: 5 })), null)
  assert.equal(parseAlertRecord(JSON.stringify({ at: 'x', titles: [], status: 'weird' }))?.status, 'writing')
})

test('X_ALERT_DAILY_CAP: 0..30, default 10', () => {
  assert.equal(alertDailyCap(undefined), ALERT_DAILY_CAP_DEFAULT)
  assert.equal(alertDailyCap('0'), 0)
  assert.equal(alertDailyCap('30'), 30)
  assert.equal(alertDailyCap('31'), ALERT_DAILY_CAP_DEFAULT)
  assert.equal(alertDailyCap('lots'), ALERT_DAILY_CAP_DEFAULT)
})

// ── Hindi alerts (the five-state election lane, owner 22 Dec 2026) ─────────

const poll: AlertInput = {
  lang: 'hi',
  reports: [
    { title: 'SP releases first list of 40 candidates for Uttar Pradesh assembly polls', summary: 'Akhilesh Yadav announced the names in Lucknow on Monday.' },
  ],
}
const POLL_LINE = 'Akhilesh Yadav has named 40 candidates in the first list for the Uttar Pradesh assembly polls.'
const POLL_HI = 'अखिलेश यादव ने उत्तर प्रदेश विधानसभा चुनाव के लिए 40 उम्मीदवारों की पहली सूची जारी की।'

test('a faithful Hindi translation of a checked line passes', () => {
  assert.deepEqual(checkAlertLine(POLL_LINE, poll, NAMES), [])
  assert.deepEqual(checkHindiLine(POLL_HI, POLL_LINE, poll, NAMES), [])
})

test('the Hindi line may not add numbers, outlets, hearsay or strong words, and must be Hindi', () => {
  const has = (hindi: string, re: RegExp) => checkHindiLine(hindi, POLL_LINE, poll, NAMES).some((i) => re.test(i))
  assert.ok(has('अखिलेश यादव ने उत्तर प्रदेश चुनाव के लिए 45 उम्मीदवारों की पहली सूची जारी की।', /numbers the English line does not have: 45/))
  assert.ok(has('पीटीआई के अनुसार अखिलेश यादव ने उत्तर प्रदेश चुनाव के लिए 40 उम्मीदवारों की सूची जारी की।', /outlet/))
  assert.ok(has('सूत्रों के मुताबिक अखिलेश यादव ने उत्तर प्रदेश चुनाव के लिए 40 उम्मीदवारों की सूची जारी की।', /sources say/))
  assert.ok(has('अखिलेश यादव ने साजिश का आरोप लगाते हुए 40 उम्मीदवारों की पहली सूची जारी की।', /strong word/))
  assert.ok(has(POLL_LINE, /written in Hindi/))
  assert.ok(has('ब्रेकिंग: अखिलेश यादव ने उत्तर प्रदेश चुनाव के लिए 40 उम्मीदवारों की सूची जारी की।', /code adds it/))
  assert.ok(has('', /missing/))
  // Devanagari digits count as the same numbers.
  assert.deepEqual(checkHindiLine('अखिलेश यादव ने उत्तर प्रदेश विधानसभा चुनाव के लिए ४० उम्मीदवारों की पहली सूची जारी की।', POLL_LINE, poll, NAMES), [])
})

test('care rules hold in Hindi too', () => {
  const suicide: AlertInput = { ...poll, care: ['suicide'] }
  assert.ok(checkHindiLine('लखनऊ में एक नेता ने फांसी लगाकर आत्महत्या की, पुलिस जांच कर रही है।', 'A leader in Lucknow died by suicide, police said.', suicide, NAMES).some((i) => /method/.test(i)))
  const communal: AlertInput = { ...poll, care: ['communal'] }
  assert.ok(checkHindiLine('लखनऊ में चुनावी रैली के बाद मुस्लिम और हिंदू गुटों में झड़प हुई।', 'Clashes broke out after an election rally in Lucknow, police said.', communal, NAMES).some((i) => /religious/.test(i)))
})

test('writeAlertLine in Hindi returns the Hindi line, and never the English one alone', async () => {
  const ok = await writeAlertLine(async () => JSON.stringify({ line: POLL_LINE, hindi: POLL_HI, tags: ['Uttar Pradesh'] }), poll, NAMES)
  assert.equal(ok.line, POLL_LINE)
  assert.equal(ok.hindi, POLL_HI)
  // No Hindi in either answer: no alert at all, not an English one.
  let calls = 0
  const none = await writeAlertLine(async () => (calls++, JSON.stringify({ line: POLL_LINE })), poll, NAMES)
  assert.equal(calls, 2)
  assert.equal(none.line, null)
  assert.equal(none.hindi, null)
  // An English alert asks for no Hindi.
  assert.equal((await writeAlertLine(async () => JSON.stringify({ line: GOOD }), blast, NAMES)).hindi, null)
  assert.match(buildAlertPrompt(poll).system, /"hindi": string/)
  assert.doesNotMatch(buildAlertPrompt(blast).system, /"hindi"/)
})

test('a Hindi alert has the Hindi prefix and helpline, and its link reply has no English line', () => {
  assert.equal(alertTweetText(POLL_HI, ['#UttarPradesh'], [], 'hi'), `ब्रेकिंग: ${POLL_HI}\n\n#UttarPradesh`)
  assert.match(alertTweetText(POLL_HI, [], ['suicide'], 'hi'), /हेल्पलाइन: 14416/)
  assert.equal(alertLinkText('An English fact line.', 'Title', 'https://newsedition.in/a', ['#UP'], 'hi'), 'पूरी खबर: https://newsedition.in/a\n\n#UP')
})

test('the election lane is counted on its own', () => {
  const now = new Date('2027-02-10T10:00:00Z')
  const at = now.toISOString()
  const recs: AlertRecord[] = [
    { at, dry: false, status: 'sent', titles: ['a'] },
    { at, dry: false, status: 'sent', titles: ['b'], lang: 'hi', lane: 'election' },
    { at, dry: false, status: 'sent', titles: ['c'], lang: 'hi', lane: 'election' },
  ]
  assert.equal(alertsToday(recs, now, false), 3)
  assert.equal(alertsToday(recs, now, false, 'general'), 1)
  assert.equal(alertsToday(recs, now, false, 'election'), 2)
})

test('one story is alerted once, whatever language its alert went out in', () => {
  const recs: AlertRecord[] = [{ at: new Date().toISOString(), dry: false, status: 'sent', titles: [poll.reports[0].title], lang: 'hi', lane: 'election', text: `ब्रेकिंग: ${POLL_HI}` }]
  assert.ok(isAlerted(recs, ['Samajwadi Party releases first list of 40 candidates for Uttar Pradesh polls'], false))
})

test("a leader's statement is posted as that leader's words, never as fact (English and Hindi)", () => {
  const said: AlertInput = {
    lang: 'hi',
    statement: true,
    reports: [{ title: 'Akhilesh Yadav says BJP fears defeat in Uttar Pradesh polls', summary: 'The SP chief spoke at a rally in Azamgarh on Monday.' }],
  }
  const told = 'The BJP fears defeat in the Uttar Pradesh polls, the SP chief told a rally in Azamgarh on Monday.'
  assert.deepEqual(checkAlertLine(told, said, NAMES), [])
  const bare = 'BJP is afraid of losing the Uttar Pradesh polls, as the campaign heats up in Azamgarh this week.'
  assert.ok(checkAlertLine(bare, said, NAMES).some((i) => /what someone said/.test(i)))
  const ok = 'Akhilesh Yadav said at a rally in Azamgarh that the BJP fears defeat in the Uttar Pradesh polls.'
  assert.deepEqual(checkHindiLine('अखिलेश यादव ने आजमगढ़ की रैली में कहा कि भाजपा उत्तर प्रदेश चुनाव में हार से डरी है।', ok, said, NAMES), [])
  assert.ok(checkHindiLine('भाजपा उत्तर प्रदेश चुनाव में हार से डरी हुई है, आजमगढ़ में चुनावी माहौल गर्म है।', ok, said, NAMES).some((i) => /who said it/.test(i)))
  assert.match(buildAlertPrompt(said).system, /Never state the claim itself as fact/)
})

test('writeAlertLine with a Hindi Facebook copy: Hindi returned when it passes, English alone when only the Hindi fails', async () => {
  const hindiOk = 'काबुल के एक स्कूल में धमाके में 7 लोगों की मौत हो गई और 90 से ज़्यादा घायल हुए हैं, अधिकारियों ने कहा।'
  const both = JSON.stringify({ line: GOOD, hindi: hindiOk, tags: ['Kabul'] })
  const out = await writeAlertLine(async () => both, { ...blast, withHindi: true }, NAMES)
  assert.equal(out.line, GOOD)
  assert.equal(out.hindi, hindiOk)
  let calls = 0
  const badHindi = JSON.stringify({ line: GOOD, hindi: '', tags: ['Kabul'] })
  const alone = await writeAlertLine(async () => (calls++, badHindi), { ...blast, withHindi: true }, NAMES)
  assert.equal(calls, 2)
  assert.equal(alone.line, GOOD)
  assert.equal(alone.hindi, null)
  // Without the flag nothing changes: no Hindi asked for, none returned.
  const plain = await writeAlertLine(async () => both, blast, NAMES)
  assert.equal(plain.hindi, null)
})

test('a place a report misspells is spelled right in the line, its Hindi and its hashtag (2 Jan 2027)', async () => {
  const input: AlertInput = { reports: [{ title: '7 pilgrims charred to death in car-truck collision in Andhra Pradeh', summary: '' }], withHindi: true }
  const answers = [
    { line: 'Andhra Pradeh: 7 pilgrims died in a collision between a car and a truck.', hindi: 'आंध्र प्रादेह में कार और ट्रक की टक्कर में 7 श्रद्धालुओं की मौत हो गई।', tags: ['Andhra Pradeh'] },
    { line: 'Andhra Pradesh: 7 pilgrims died in a collision between a car and a truck.', hindi: 'आंध्र प्रदेश में कार और ट्रक की टक्कर में 7 श्रद्धालुओं की मौत हो गई।', tags: ['Andhra Pradeh', 'Andhra Pradesh'] },
  ]
  let n = 0
  let told = ''
  const out = await writeAlertLine(async (m) => { told = m[m.length - 1].content; return JSON.stringify(answers[n++]) }, input, [])
  assert.equal(n, 2)
  assert.match(told, /write "Pradesh", not "Pradeh"/)
  assert.equal(out.line, answers[1].line)
  assert.equal(out.hindi, answers[1].hindi)
  assert.deepEqual(out.tags, ['Andhra Pradesh'])
  const stuck = await writeAlertLine(async () => JSON.stringify(answers[0]), input, [])
  assert.equal(stuck.line, null)
})
