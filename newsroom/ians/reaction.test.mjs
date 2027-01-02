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

test('an avalanche rescue is nobody\'s view of the attacks on Iran (5:30 PM package of 2 Jan 2027)', () => {
  const chosen = [
    { name: 'a', title: 'ईरान पर हमले से भड़के नसीम सिद्दीकी बोले- अमेरिका के बुरे दिन जल्द शुरू होंगे!', text: 'सेना ने क्षेत्र में हमले किए, खतरा बढ़ा।' },
    { name: 'b', title: '"मिडिल ईस्ट समेत पूरी दुनिया पर पड़ेगा हमलों का असर"', text: '' },
  ]
  const gurez = { name: 'g', title: 'Gurez Valley में हिमस्खलन का खतरा! सेना और वायुसेना ने 41 लोगों को सुरक्षित निकाला', text: 'सेना ने क्षेत्र के स्थानीय लोगों को निकाला। स्थानीय लोगों ने कहा, खतरा बढ़ा।' }
  assert.equal(pickReaction([gurez], chosen), null)
  const real = { name: 'r', title: 'ईरान पर अमेरिका के हमले को लेकर लखनऊ के लोगों ने दी प्रतिक्रिया' }
  assert.equal(pickReaction([gurez, real], chosen).name, 'r')
  // Thrown out by the quality check: not offered again in the slot's next version.
  assert.equal(pickReaction([gurez, real], chosen, new Set(['r'])), null)
})

test('people spoken to, people it happened to and a leader\'s reaction are no public reaction', () => {
  for (const t of ['सड़क हादसे में 4 लोगों की मौत, मंत्री ने कहा जांच होगी', 'CM योगी ने लोगों से कहा, अफवाहों से बचें', 'ईरान पर हमले को लेकर राहुल गांधी की प्रतिक्रिया', 'बाढ़ में फंसे लोगों को निकाला गया']) assert.equal(isPublicReaction(t), false, t)
  for (const t of ['स्थानीय लोगों ने कहा, पानी नहीं आता', 'बजट पर जनता की राय', 'किसानों ने जताई नाराजगी', 'स्थानीय निवासी बोले, सड़क टूटी है']) assert.equal(isPublicReaction(t), true, t)
})
