import { test } from 'node:test'
import assert from 'node:assert/strict'
import { AI_COVER_MARK, pickHero, type HeroCandidate } from './hero'
import { AI_COVER_LABEL } from './images'

const now = new Date('2026-12-23T07:00:00Z')
const hoursAgo = (h: number) => new Date(now.getTime() - h * 3_600_000)
const words = (n: number) => `<p>${Array.from({ length: n }, () => 'word').join(' ')}</p>`

function c(over: Partial<HeroCandidate>): HeroCandidate {
  return { id: 1, title: 'A story', coverImage: 'https://res.cloudinary.com/x.jpg', content: words(800), isFeatured: false, isBreaking: false, publishedAt: hoursAgo(2), ...over }
}

test('the AI cover mark matches the label the pipeline writes', () => {
  assert.ok(AI_COVER_LABEL.includes(AI_COVER_MARK))
})

test('a featured article of the last day wins', () => {
  const f = c({ id: 5, isFeatured: true, publishedAt: hoursAgo(10) })
  assert.equal(pickHero([f], [c({ id: 6 })], now)?.id, 5)
})

test('an old featured article gives way to a feature-worthy recent one, explainers first', () => {
  const old = c({ id: 1, isFeatured: true, publishedAt: hoursAgo(24 * 5) })
  const recent = [
    c({ id: 2, title: 'Markets close higher', publishedAt: hoursAgo(1) }),
    c({ id: 3, title: 'Why the FCRA bill sparks debate', publishedAt: hoursAgo(3) }),
    c({ id: 4, title: 'Illustrated story', content: words(800) + AI_COVER_LABEL, publishedAt: hoursAgo(0.5) }),
    c({ id: 7, title: 'Blast kills 12', isBreaking: true, publishedAt: hoursAgo(0.2) }),
  ]
  assert.equal(pickHero([old], recent, now)?.id, 3)
  assert.equal(pickHero([old], recent.filter((a) => a.id !== 3), now)?.id, 2)
})

test('thin or photo-less stories never fill the slot; the old featured one stays as a last resort', () => {
  const old = c({ id: 1, isFeatured: true, publishedAt: hoursAgo(24 * 5) })
  const recent = [c({ id: 2, content: words(200) }), c({ id: 3, coverImage: null })]
  assert.equal(pickHero([old], recent, now)?.id, 1)
  assert.equal(pickHero([], [], now), null)
})
