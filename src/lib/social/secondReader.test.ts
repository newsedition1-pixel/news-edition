import { test } from 'node:test'
import assert from 'node:assert/strict'
import { oldEvent, parseReader, readerPrompt, secondReaderOn, type AlertCheck, type ReaderInput } from './secondReader'

const ALERT: ReaderInput = { kind: 'alert', line: 'Five killed as bus falls into gorge in Uttarakhand', hindi: 'उत्तराखंड में बस खाई में गिरी, 5 की मौत', reports: [{ title: 'Bus falls into gorge', summary: 'Five people died.' }] }
const ENGLISH: ReaderInput = { ...ALERT, hindi: null }
const QUOTE: ReaderInput = { kind: 'quote', quote: 'किसानों का हक हम दिलाकर रहेंगे', name: 'अखिलेश यादव', role: 'सपा अध्यक्ष', report: 'अखिलेश यादव ने कहा' }

test('no readable yes or no is no verdict', () => {
  for (const raw of [null, '', 'yes', '{}', '{"ok":"true"}']) assert.equal(parseReader(ALERT, raw), null)
  assert.equal(parseReader(ALERT, '{"ok":true}'), null, 'the Hindi line needs its own answer')
  assert.equal(parseReader(ENGLISH, '{"ok":true}')?.pass, true)
  assert.equal(parseReader(QUOTE, '```json\n{"ok":false,"why":"said by a rival"}\n```')?.why, 'said by a rival')
})

test('the Hindi copy is judged on its own', () => {
  const v = parseReader(ALERT, '{"ok":true,"hindi_ok":false,"why":"the Hindi names another state"}')
  assert.deepEqual([v?.pass, v?.hindiOk], [true, false])
})

test('the reader gets the line, the reports and the card', () => {
  assert.ok(readerPrompt(ALERT).user.includes('HINDI LINE') && readerPrompt(ALERT).system.includes('hindi_ok'))
  assert.ok(!readerPrompt(ENGLISH).system.includes('hindi_ok'))
  assert.ok(readerPrompt(QUOTE).user.includes('अखिलेश यादव'))
  assert.equal(secondReaderOn('off'), false)
  assert.equal(secondReaderOn(''), true)
})

const NOW = new Date('2027-01-02T02:15:00Z') // 7:45 AM in India
const dated = (page: string, now = NOW): AlertCheck => ({ kind: 'alert', line: 'Powai: a truck killed 2 pedestrians', hindi: null, reports: [{ title: 'Two killed in Powai', summary: '' }], now, page })
const answer = (c: AlertCheck, event: string) => oldEvent(parseReader(c, `{"ok":true,${event}}`)!.event, c)

test('an event more than a day old is no breaking news', () => {
  const powai = dated('The crash happened in the early hours of December 31, around 4:30 am.')
  assert.match(answer(powai, '"event_date":"2026-12-31","event_time":"04:30","event_in_india":true') ?? '', /more than a day old/)
  assert.match(answer(powai, '"event_date":"2026-12-31","event_time":null,"event_in_india":true') ?? '', /more than a day old/)
})

test('a fresh event, no day, a day the report does not name and an odd answer never stop a line', () => {
  const friday = dated('The accident happened on Friday night.')
  assert.equal(answer(friday, '"event_date":"2027-01-01","event_time":"20:30","event_in_india":true'), null)
  assert.equal(answer(friday, '"event_date":"2027-01-01","event_in_india":true'), null)
  assert.equal(answer(friday, '"event_date":"2026-12-20","event_in_india":true'), null, 'the page never names 20 December')
  assert.equal(answer(friday, '"event_date":null'), null)
  assert.equal(answer(friday, '"event_date":"2026-02-31"'), null)
  assert.equal(parseReader(friday, '{"ok":true}')?.event, null)
  assert.equal(answer(dated('on December 31 (local time)'), '"event_date":"2026-12-31","event_in_india":false'), null, 'abroad the day may have ended hours later')
})

test('the reader is told the time and shown the page', () => {
  const p = readerPrompt(dated('The crash happened on December 31.'))
  assert.ok(p.user.startsWith('NOW: Saturday, 2 January 2027, 07:45 India time') && p.user.includes('PAGE OF REPORT 1') && p.system.includes('event_date'))
  assert.ok(!readerPrompt(ALERT).system.includes('event_date'))
})
