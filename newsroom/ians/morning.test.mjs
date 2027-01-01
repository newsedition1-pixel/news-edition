import test from 'node:test'
import assert from 'node:assert/strict'
import { morningDescription, morningPosted, morningTitle, thumbLines } from './morningText.mjs'
import { expectedSeconds, morningMode, morningReady } from './morning.mjs'

const DAY = '2027-01-02'

test('the title has the real date, the story and the count, in 100 characters', () => {
  const t = morningTitle(DAY, 'यूपी बोर्ड परीक्षा की तारीखें घोषित', 14)
  assert.ok(t.startsWith('2 January 2027 UP News Today | यूपी बोर्ड'))
  assert.ok(t.endsWith('| यूपी की 14 बड़ी खबरें'))
  const long = morningTitle(DAY, 'लखनऊ में मुख्यमंत्री ने नई योजना की घोषणा की और अधिकारियों को सख्त निर्देश दिए कि काम समय पर हो', 18)
  assert.ok(long.length <= 100, String(long.length))
  assert.ok(long.endsWith('| यूपी की 18 बड़ी खबरें'))
  assert.equal(morningTitle(DAY, '', 12), '2 January 2027 UP News Today | यूपी की 12 बड़ी खबरें')
})

test('the description marks the day, and not as the evening bulletin', () => {
  const d = morningDescription({ day: DAY, n: 12, chapters: [{ start: 0, title: 'शुरुआत' }, { start: 20, title: 'राशन' }, { start: 50, title: 'मौसम' }], outro: 'आपके जिले में कोहरा है?' })
  assert.ok(morningPosted([{ snippet: { description: d } }], DAY))
  assert.ok(!morningPosted([{ snippet: { description: d } }], '2027-01-03'))
  assert.ok(!/^Bulletin: /m.test(d))
  assert.match(d, /0:20 राशन/)
  assert.ok(!/IANS|AI/.test(d))
})

test('thumbnail lines: short headlines only, at most three', () => {
  const s = (headline) => ({ headline })
  assert.deepEqual(thumbLines([s('राशन वितरण की नई तारीख'), s('x'.repeat(60)), s('कोहरे का रेड अलर्ट'), s('सपा की नई सूची'), s('चौथी खबर यहां है')]), ['राशन वितरण की नई तारीख', 'कोहरे का रेड अलर्ट', 'सपा की नई सूची'])
})

test('off unless switched on, and dry wherever IANS is dry', () => {
  assert.equal(morningMode({}), 'off')
  assert.equal(morningMode({ UP_MORNING: 'off', IANS_AUTO: 'on' }), 'off')
  assert.equal(morningMode({ UP_MORNING: 'on' }), 'off')
  assert.equal(morningMode({ UP_MORNING: 'on', IANS_AUTO: 'on' }), 'on')
  assert.equal(morningMode({ UP_MORNING: 'sample', IANS_AUTO: 'on' }), 'sample')
  assert.equal(morningMode({ UP_MORNING: 'on', IANS_AUTO: 'dry' }), 'dry')
})

test('too few stories or too short: not sent to the gate', () => {
  const n = (k) => Array.from({ length: k }, () => ({}))
  assert.match(morningReady({ seconds: 600 }, n(11)), /11 stories/)
  assert.match(morningReady({ seconds: 400 }, n(14)), /400 s/)
  assert.equal(morningReady({ seconds: 540 }, n(14)), '')
})

test('the length is estimated before the narrator is paid', () => {
  const script = Array.from({ length: 60 }, () => 'खबर').join(' ')
  const brief = { kind: 'brief', script }
  assert.equal(expectedSeconds(Array(12).fill(brief)), 356) // the silent render of 12 such stories ran 357 s
  assert.ok(expectedSeconds([...Array(10).fill(brief), ...Array(6).fill({ kind: 'clip', speaker: 'नेता', script })]) > 480)
})
