import { test } from 'node:test'
import assert from 'node:assert/strict'
import { newsroomXText } from './xtext'

test('X text of a newsroom video carries no AI line', () => {
  const t = newsroomXText('कुम्भ-2027 के लिए तैयारी तेज़ क्यों हुई?')
  assert.equal(t, 'कुम्भ-2027 के लिए तैयारी तेज़ क्यों हुई?')
  assert.doesNotMatch(t, /AI|एंकर/)
})

test('English presenter line is left out too, and the title stays', () => {
  const t = newsroomXText('Gold hits a record\n\nThe presenter in this video is AI-generated.')
  assert.equal(t, 'Gold hits a record')
})

test('an empty title still gives a post', () => {
  assert.equal(newsroomXText(''), 'NewsEdition')
})
