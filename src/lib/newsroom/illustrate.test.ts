import test from 'node:test'
import assert from 'node:assert/strict'
import { illustrationPrompt } from './illustrate'

test('an illustration prompt describes a generic scene and keeps people, text and logos out', () => {
  const p = illustrationPrompt('cricket stadium at night, trophy on a table', 'भारत U-19 महिला टीम')
  assert.match(p, /cricket stadium at night/)
  assert.match(p, /भारत U-19/)
  assert.match(p, /no real, named or recognisable people/)
  assert.match(p, /No text/)
  assert.equal(illustrationPrompt('   '), '')
})
