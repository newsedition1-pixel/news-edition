import test from 'node:test'
import assert from 'node:assert/strict'
import { isReasoningModel, isRetiredModel, SMALL_MODEL, textModel, WRITER_MODEL } from './textModels'

test('a setting that names a model OpenAI shuts down on 14 Jan 2027 gets the replacement', () => {
  for (const m of ['gpt-4.1', 'GPT-4.1', 'gpt-4.1-2025-04-14', 'gpt-4.1-mini', 'gpt-4o', 'gpt-4o-mini', 'gpt-4o-mini-2024-07-18', ' gpt-4o ', 'gpt-4', 'gpt-4-turbo', 'gpt-3.5-turbo']) {
    assert.ok(isRetiredModel(m), m)
    assert.equal(textModel('writer', m), WRITER_MODEL, m)
    assert.equal(textModel('small', m), SMALL_MODEL, m)
  }
})

test('a current model in the settings is kept, the first one filled in wins, and blank means unset', () => {
  assert.equal(textModel('writer', undefined, 'gpt-6.2-sol'), 'gpt-6.2-sol')
  assert.equal(textModel('writer', '', ' gpt-6-luna ', 'gpt-4.1'), 'gpt-6-luna')
  assert.equal(textModel('writer', 'gpt-5.4-mini'), 'gpt-5.4-mini')
  assert.equal(textModel('writer'), WRITER_MODEL)
  assert.equal(textModel('small', '  '), SMALL_MODEL)
})

test('the replacements are not retired themselves and take the reasoning parameters', () => {
  for (const m of [WRITER_MODEL, SMALL_MODEL]) {
    assert.ok(!isRetiredModel(m))
    assert.ok(isReasoningModel(m), `${m} would be sent temperature and max_tokens, which it refuses`)
  }
  for (const m of ['o4-mini', 'gpt-5', 'gpt-5.4', 'gpt-10']) assert.ok(isReasoningModel(m), m)
  for (const m of ['gpt-4.1', 'gpt-4o-mini']) assert.ok(!isReasoningModel(m), m)
})
