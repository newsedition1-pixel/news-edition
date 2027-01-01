import test from 'node:test'
import assert from 'node:assert/strict'
import { findPlace, isPlaceFile, placeExtra, tooOld } from './quotephoto.mjs'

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

test('findPlace: with the Commons search busy, the picture comes from the place\'s category', async (t) => {
  const page = { title: 'File:White House north side.jpg', imageinfo: [{ mime: 'image/jpeg', width: 3000, height: 2000, url: 'https://x/full.jpg', thumburl: 'https://x/w.jpg', extmetadata: { LicenseShortName: { value: 'CC BY-SA 4.0' }, Artist: { value: 'A' } } }] }
  const exact = { ...page, title: 'File:Trade Office Building.jpg' }
  const asked = []
  let busy = true
  t.mock.method(globalThis, 'setTimeout', (fn) => { queueMicrotask(fn); return 0 })
  t.mock.method(globalThis, 'fetch', async (url) => {
    const u = String(url)
    asked.push(u.match(/generator=(\w+)/)?.[1] ?? 'wikidata')
    const body = u.includes('wikidata') ? { search: [] } : u.includes('generator=search') ? (busy ? { error: { code: 'cirrussearch-too-busy-error' } } : { query: { pages: {} } }) : { query: { pages: { 1: page, 2: exact } } }
    return { ok: true, status: 200, json: async () => body }
  })
  const found = await findPlace({ nameEn: 'Trade Office Building' })
  assert.equal(found?.file, 'Trade Office Building.jpg')
  assert.deepEqual(asked.filter((x) => x !== 'wikidata'), ['search', 'search', 'search', 'search', 'categorymembers'])
  // A search that answers, with nothing in it, is an answer: no more calls.
  busy = false
  asked.length = 0
  assert.equal(await findPlace({ nameEn: 'Trade Office Building' }), null)
  assert.deepEqual(asked, ['wikidata', 'search'])
})
