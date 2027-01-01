import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseReader, readerPrompt, secondReaderOn, type ReaderInput } from './secondReader'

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
