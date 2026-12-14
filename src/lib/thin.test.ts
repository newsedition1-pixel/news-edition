import { test } from 'node:test'
import assert from 'node:assert/strict'
import { isThinArticle, parseThinWords, DEFAULT_THIN_WORDS } from './thin'

const words = (n: number) => '<p>' + Array.from({ length: n }, (_, i) => `w${i}`).join(' ') + '</p>'

test('parseThinWords: default, 0 = off, bad values fall back', () => {
  assert.equal(parseThinWords(undefined), DEFAULT_THIN_WORDS)
  assert.equal(parseThinWords(''), DEFAULT_THIN_WORDS)
  assert.equal(parseThinWords('0'), 0)
  assert.equal(parseThinWords('350'), 350)
  assert.equal(parseThinWords('abc'), DEFAULT_THIN_WORDS)
  assert.equal(parseThinWords('-5'), DEFAULT_THIN_WORDS)
  assert.equal(parseThinWords('99999'), DEFAULT_THIN_WORDS)
})

test('isThinArticle counts words without tags', () => {
  assert.equal(isThinArticle(words(399), 400), true)
  assert.equal(isThinArticle(words(400), 400), false)
  assert.equal(isThinArticle('<p>one&nbsp;two</p><h2>three</h2>', 4), true)
  assert.equal(isThinArticle(null, 400), true)
})

test('isThinArticle is off when the limit is 0', () => {
  assert.equal(isThinArticle(words(10), 0), false)
})
