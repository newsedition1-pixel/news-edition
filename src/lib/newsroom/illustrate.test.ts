import test from 'node:test'
import assert from 'node:assert/strict'
import { illustrationPrompt } from './illustrate'

test('an illustration prompt describes a generic scene and keeps people, text and trademarks out', () => {
  const p = illustrationPrompt('cricket stadium at night, trophy on a table', 'भारत U-19 महिला टीम')
  assert.match(p, /cricket stadium at night/)
  assert.match(p, /भारत U-19/)
  assert.match(p, /no real, named or recognisable people/)
  assert.match(p, /no text, letters/)
  assert.match(p, /Never draw the crest, emblem or logo of a cricket board/)
  assert.equal(illustrationPrompt('   '), '')
})

test('national teams keep their real flag and colours, and the country name may be on a jersey', () => {
  const p = illustrationPrompt('team lined up on the field', 'India U-19 women refuse Asia Cup trophy')
  assert.match(p, /correct national flag where one naturally belongs/)
  assert.match(p, /Only when the story is about a national sports team/)
  assert.match(p, /"INDIA"/)
  assert.match(p, /In any other story, show no sports kits/)
  assert.match(p, /never readable numbers or words/)
})
