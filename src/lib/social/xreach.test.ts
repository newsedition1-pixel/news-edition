import test from 'node:test'
import assert from 'node:assert/strict'
import { reachCap, reachKind, reachOn, withReach } from './xreach'

test('the kinds that did well on X are found in headlines', () => {
  const cases: [string, string | null][] = [
    ["Ahaan Panday's cousin Ronit Kanuga, a Bollywood assistant director, dies in Mumbai", 'known person'],
    ['L&T chairman emeritus AM Naik passes away at 84', 'known person'],
    ['TV presenter Eamonn Holmes has died aged 67', 'known person'],
    ['WhatsApp, Instagram and Facebook down for thousands of users', 'service down'],
    ["Sainsbury's hit by cyber attack, customer data exposed", 'service down'],
    ['12 killed as bus and truck crash on Sharjah road', 'crash'],
    ['Nine pilgrims dead after car collides with lorry in Andhra', 'crash'],
    ['Goods train derails near Kanpur', 'crash'],
    ['Milwaukee police respond to shooting with multiple victims', 'shooting'],
    ['PM Modi condoles death of veteran actor', null],
    ['Union Minister says 28 dead in avalanche', null],
    ['Sensex crashes 900 points as bank shares go down', null],
    ['Two arrested in Pune pub shooting case', null],
    ['Trump warns Iran over new strikes', null],
    ['India wins shooting medal at Asian Games', null],
  ]
  for (const [title, kind] of cases) assert.equal(reachKind([title]), kind, title)
})

test('points are added once and never pass 100', () => {
  const base = { score: 40, reasons: ['x'] }
  assert.equal(withReach(base, null), base)
  assert.equal(withReach(base, 'known person').score, 55)
  assert.equal(withReach({ score: 95, reasons: [] }, 'service down').score, 100)
  assert.match(withReach(base, 'crash').reasons.at(-1) ?? '', /crash/)
})

test('only those kinds may pass the ordinary limit, up to the full one', () => {
  assert.equal(reachCap(12, 20, null), 12)
  assert.equal(reachCap(12, 20, 'crash'), 20)
  assert.equal(reachCap(12, 8, 'crash'), 12)
})

test('one switch', () => {
  assert.equal(reachOn(undefined), true)
  assert.equal(reachOn(' OFF'), false)
})
