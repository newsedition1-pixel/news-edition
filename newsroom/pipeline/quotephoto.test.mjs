import test from 'node:test'
import assert from 'node:assert/strict'
import { isPlaceFile, placeExtra, tooOld } from './quotephoto.mjs'

test('tooOld: the latest year in Commons\' date text counts; no year or no limit keeps the photo', () => {
  const now = new Date('2027-01-01T00:00:00Z')
  assert.equal(tooOld('2006-04-21', 12, now), true)
  assert.equal(tooOld('<time datetime="2024-07-30">30 July 2024</time>', 12, now), false)
  assert.equal(tooOld('Taken in 1998, scanned 2016', 12, now), false)
  assert.equal(tooOld('Unknown date', 12, now), false)
  assert.equal(tooOld(undefined, 12, now), false)
  assert.equal(tooOld('2006-04-21', 0, now), false)
})

test('isPlaceFile: every word of the place in the file name, no map, stamp, event or other place', () => {
  assert.equal(isPlaceFile('Rashtrapati Bhavan (Presidential Palace), New Delhi.jpg', 'Rashtrapati Bhavan'), true)
  assert.equal(isPlaceFile('Palace_of_Assembly_Chandigarh_2018.jpg', 'Palace of Assembly Chandigarh'), true)
  assert.equal(isPlaceFile('Palace of Justice Chandigarh.jpg', 'Palace of Assembly Chandigarh'), false)
  assert.equal(isPlaceFile('Rashtrapati Bhavan plan map.jpg', 'Rashtrapati Bhavan'), false)
  assert.equal(isPlaceFile('The Prime Minister with guests at Rashtrapati Bhavan.jpg', 'Rashtrapati Bhavan'), false)
  assert.equal(isPlaceFile('Anything.jpg', 'India'), false)
  // Seen in the first sample: an exhibit in the museum, not the building.
  assert.equal(isPlaceFile('Rashtrapati Bhavan Museum 5.jpg', 'Rashtrapati Bhavan'), false)
  assert.equal(placeExtra('Rashtrapati Bhavan.jpg', 'Rashtrapati Bhavan'), 0)
  assert.equal(placeExtra('Rashtrapati Bhavan seen from Kartavya Path.jpg', 'Rashtrapati Bhavan'), 4)
})
