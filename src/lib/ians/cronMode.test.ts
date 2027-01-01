import test from 'node:test'
import assert from 'node:assert/strict'
import { iansCronMode } from './cronMode'

const at = (hhmm: string) => iansCronMode(new Date(`2026-12-31T${hhmm}:00Z`))

test('the hourly statement Reel runs at :00 IST from 7 AM to 11 PM', () => {
  assert.equal(at('01:30'), 'clip') // 7:00 AM IST
  assert.equal(at('05:30'), 'clip') // 11:00 AM IST
  assert.equal(at('17:30'), 'clip') // 11:00 PM IST
  assert.equal(at('18:30'), null)
  assert.equal(at('00:30'), null)
})

test('packages at 11:30 AM, 5:30 PM and 9:30 PM IST', () => {
  assert.equal(at('06:00'), 'pair')
  assert.equal(at('12:00'), 'pair')
  assert.equal(at('16:00'), 'roundup')
})

test('each package slot gets a catch-up run 15 minutes later', () => {
  assert.equal(at('06:15'), 'pair')
  assert.equal(at('12:15'), 'pair')
  assert.equal(at('16:15'), 'roundup')
  assert.equal(at('07:15'), 'breaking')
})

test('the breaking lane fills the other quarters from 7:30 AM to 11:15 PM IST, and nothing runs at night', () => {
  assert.equal(at('03:00'), 'breaking')
  assert.equal(at('03:15'), 'breaking')
  assert.equal(at('02:45'), 'breaking')
  assert.equal(at('17:45'), 'breaking')
  assert.equal(at('01:45'), null)
  assert.equal(at('18:00'), null)
  assert.equal(at('21:15'), null)
})

test('a timer a minute or two late still gets its slot', () => {
  assert.equal(at('05:32'), 'clip')
  assert.equal(at('05:58'), 'pair')
  assert.equal(at('06:02'), 'pair')
  assert.equal(at('15:59'), 'roundup')
})

test('the long UP bulletin at 10:15 PM IST, with a catch-up at 10:30 PM', () => {
  assert.equal(at('16:45'), 'bulletin')
  assert.equal(at('17:00'), 'bulletin')
  assert.equal(at('17:15'), 'breaking')
  assert.equal(at('16:30'), 'clip')
})

test('the Haryana packages at 7:30 AM and 2:15 PM IST, each with a catch-up 15 minutes later', () => {
  for (const t of ['02:00', '02:15', '08:45', '09:00', '08:46', '02:02']) assert.equal(at(t), 'haryana', t)
  assert.equal(at('08:30'), 'clip')
  assert.equal(at('01:30'), 'clip')
  assert.equal(at('02:45'), 'breaking')
  assert.equal(at('09:15'), 'breaking')
})

test('the morning UP bulletin starts at 4:15 AM IST, with a catch-up at 4:30', () => {
  assert.equal(at('22:45'), 'morning')
  assert.equal(at('23:00'), 'morning')
  assert.equal(at('22:30'), null)
  assert.equal(at('23:15'), null)
})
