import { test } from 'node:test'
import assert from 'node:assert/strict'
import { bandText, deskLabel, escapeMarkup, headlineSize, posterHeadline, posterHelpline, posterTime } from './breakingPosterLayout'

test('poster headline: the checked line without the BREAKING lead, hashtags and links', () => {
  assert.equal(posterHeadline('BREAKING: Quake hits Assam\n\n#Assam #NewsEdition'), 'Quake hits Assam')
  assert.equal(posterHeadline('ब्रेकिंग: यूपी में बड़ा हादसा #UP https://x.co/a'), 'यूपी में बड़ा हादसा')
  assert.equal(posterHeadline('Rate cut by 25 bps'), 'Rate cut by 25 bps')
})

test('poster words follow the language', () => {
  assert.equal(bandText('en'), 'BREAKING NEWS')
  assert.equal(bandText('hi'), 'ब्रेकिंग न्यूज़')
  assert.equal(deskLabel('world', 'hi'), 'दुनिया')
  assert.equal(deskLabel('entertainment', 'en'), 'ENTERTAINMENT')
  assert.equal(deskLabel(null, 'en'), null)
  assert.equal(deskLabel('unknown-desk', 'en'), null)
  assert.match(posterHelpline('hi'), /14416/)
})

test('poster time is India time in both languages', () => {
  const at = new Date('2026-12-24T14:40:00Z') // 8:10 PM IST
  assert.equal(posterTime(at, 'en'), '24 Dec 2026 · 8:10 PM IST')
  assert.equal(posterTime(at, 'hi'), '24 दिसंबर 2026 · रात 8:10 बजे')
  assert.equal(posterTime(new Date('2026-12-24T19:00:00Z'), 'en'), '25 Dec 2026 · 12:30 AM IST')
})

test('long headlines get smaller type, markup is escaped', () => {
  assert.ok(headlineSize('a'.repeat(40)) > headlineSize('a'.repeat(180)))
  assert.equal(escapeMarkup('A & B <c>'), 'A &amp; B &lt;c&gt;')
})
