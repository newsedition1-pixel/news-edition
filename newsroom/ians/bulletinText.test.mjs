import test from 'node:test'
import assert from 'node:assert/strict'
import { bulletinDescription, bulletinPosted, bulletinTitle, chapterLines, hindiDate, istDay, stamp } from './bulletinText.mjs'

test('dates and stamps', () => {
  assert.equal(hindiDate('2026-12-31'), '31 दिसंबर')
  assert.equal(istDay(Date.parse('2026-12-31T19:00:00Z')), '2027-01-01')
  assert.equal(stamp(0), '0:00')
  assert.equal(stamp(75.9), '1:15')
  assert.equal(stamp(3725), '1:02:05')
})

test('chapters start at 0:00, drop ones under 10 s apart, and need at least 3', () => {
  const ch = [{ start: 0.4, title: 'शुरुआत' }, { start: 6, title: 'बहुत पास' }, { start: 40, title: 'अखिलेश यादव का बयान' }, { start: 130, title: 'लखनऊ' }]
  assert.deepEqual(chapterLines(ch), ['0:00 शुरुआत', '0:40 अखिलेश यादव का बयान', '2:10 लखनऊ'])
  assert.deepEqual(chapterLines(ch.slice(0, 3)), [])
})

test('title, description and the posted marker', () => {
  assert.equal(bulletinTitle('2026-12-31', 'आज UP में किसने क्या कहा?'), 'UP बुलेटिन 31 दिसंबर: आज UP में किसने क्या कहा')
  const d = bulletinDescription({ day: '2026-12-31', intro: 'आज की खबरें।', chapters: [{ start: 0, title: 'शुरुआत' }, { start: 30, title: 'एक' }, { start: 90, title: 'दो' }], outro: 'आपकी राय?' })
  assert.match(d, /0:00 शुरुआत\n0:30 एक\n1:30 दो/)
  assert.match(d, /Bulletin: 2026-12-31$/)
  assert.doesNotMatch(d, /IANS/)
  assert.equal(bulletinPosted([{ snippet: { description: d } }], '2026-12-31'), true)
  assert.equal(bulletinPosted([{ snippet: { description: d } }], '2027-01-01'), false)
})
