import test from 'node:test'
import assert from 'node:assert/strict'
import { withUtm } from './utm'

const URL_ = 'https://newsedition.in/article/cauvery-water-release'

test('adds source, medium and campaign', () => {
  assert.equal(withUtm(URL_, 'telegram', {}), `${URL_}?utm_source=telegram&utm_medium=social&utm_campaign=auto_share`)
})

test('keeps an existing utm_source and other query values', () => {
  const tagged = `${URL_}?utm_source=x`
  assert.equal(withUtm(tagged, 'facebook', {}), tagged)
  assert.equal(withUtm(`${URL_}?a=1`, 'x', {}), `${URL_}?a=1&utm_source=x&utm_medium=social&utm_campaign=auto_share`)
})

test('SOCIAL_UTM=off and non-URLs leave the link as it is', () => {
  assert.equal(withUtm(URL_, 'x', { SOCIAL_UTM: 'off' }), URL_)
  assert.equal(withUtm('not a url', 'x', {}), 'not a url')
})
