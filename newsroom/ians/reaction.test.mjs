import test from 'node:test'
import assert from 'node:assert/strict'
import { isPublicReaction, relatedTo, pickReaction } from './reaction.mjs'

test('public reaction clips are recognised', () => {
  assert.ok(isPublicReaction('अखिलेश यादव के बयान पर लखनऊ के लोगों ने दी प्रतिक्रिया'))
  assert.ok(isPublicReaction('Ayodhya: श्रद्धालुओं ने कहा, व्यवस्था अच्छी'))
  assert.equal(isPublicReaction('अखिलेश यादव: “भाजपा 2027 में हारेगी”'), false)
})

test('related means two shared meaningful words', () => {
  const chosen = [{ title: 'अखिलेश यादव: “भाजपा 2027 में हारेगी”', text: '' }]
  assert.ok(relatedTo({ title: 'अखिलेश यादव के बयान पर लोगों ने दी प्रतिक्रिया' }, chosen))
  assert.equal(relatedTo({ title: 'मुंबई में बारिश पर लोगों ने दी प्रतिक्रिया' }, chosen), false)
})

test('pickReaction skips clips already in the package', () => {
  const chosen = [{ name: 'a', title: 'अखिलेश यादव: “भाजपा 2027 में हारेगी”' }]
  const c = [{ name: 'a', title: 'x' }, { name: 'b', title: 'अखिलेश यादव के बयान पर लोगों ने दी प्रतिक्रिया' }]
  assert.equal(pickReaction(c, chosen).name, 'b')
  assert.equal(pickReaction([c[0]], chosen), null)
})
