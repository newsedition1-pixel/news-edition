import test from 'node:test'
import assert from 'node:assert/strict'
import { addGraphicEntry, buildGraphicUserText, graphicHints, keepOffYoutube, parseGraphicLog, parseGraphicVerdict, readFrames } from './graphicPure'

test('hint words are found in Hindi and English, ordinary political text has none', () => {
  assert.deepEqual(graphicHints('अखिलेश यादव बोले, भाजपा सरकार जनता को धोखा दे रही है'), [])
  assert.ok(graphicHints('मेरठ में युवक की पिटाई का वीडियो, खून से लथपथ').length >= 2)
  assert.ok(graphicHints('Police lathi charge on protesters').length >= 1)
  assert.ok(graphicHints('सड़क हादसे में तीन घायल').length >= 2)
})

test('the hints go into the question only when there are some', () => {
  assert.doesNotMatch(buildGraphicUserText('t', [], 6), /mentions/)
  assert.match(buildGraphicUserText('t', ['खून'], 8), /mentions: खून/)
})

test('verdicts are read strictly; graphic or unsure keeps a video off YouTube', () => {
  const clear = parseGraphicVerdict('{"graphic": false, "unsure": false, "frames": [], "reason": "leader speaking"}')
  assert.ok(clear && !keepOffYoutube(clear))
  const bad = parseGraphicVerdict('```json\n{"graphic": true, "frames": [2, 3], "reason": "blood on road"}\n```')
  assert.ok(bad && keepOffYoutube(bad))
  assert.deepEqual(bad?.frames, [2, 3])
  const unsure = parseGraphicVerdict('{"graphic": false, "unsure": true, "reason": "person lying on ground"}')
  assert.ok(unsure && keepOffYoutube(unsure))
  assert.equal(parseGraphicVerdict('{"graphic": "no"}'), null)
  assert.equal(parseGraphicVerdict('not json'), null)
  assert.equal(parseGraphicVerdict(undefined), null)
})

test('frames must be 1-8 small JPEGs', () => {
  const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(2000, 1)]).toString('base64')
  const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e]), Buffer.alloc(2000, 1)]).toString('base64')
  assert.equal(readFrames([jpeg, jpeg])?.length, 2)
  assert.equal(readFrames([]), null)
  assert.equal(readFrames(Array(9).fill(jpeg)), null)
  assert.equal(readFrames([png]), null)
  assert.equal(readFrames(['<script>']), null)
  assert.equal(readFrames([Buffer.concat([Buffer.from([0xff, 0xd8]), Buffer.alloc(500 * 1024)]).toString('base64')]), null)
})

test('the skip log keeps the newest 50 and survives bad data', () => {
  assert.deepEqual(parseGraphicLog('oops'), [])
  assert.deepEqual(parseGraphicLog('[{"at": 1}]'), [])
  let log = parseGraphicLog(null)
  for (let i = 0; i < 55; i++) log = addGraphicEntry(log, { at: `2026-12-31T0${i % 10}:00:00Z`, source: 'ians', title: `t${i}`, verdict: 'graphic', reason: 'blood' })
  assert.equal(log.length, 50)
  assert.equal(log[0].title, 't54')
  assert.deepEqual(parseGraphicLog(JSON.stringify(log)).length, 50)
})
