import test from 'node:test'
import assert from 'node:assert/strict'
import { applyBulletinFacts, bulletinFactPrompt, bulletinPrompt, checkBulletin, MIN_STORIES } from './bulletinPlan'

const script = 'लखनऊ में आज समाजवादी पार्टी के अध्यक्ष अखिलेश यादव ने गठबंधन को लेकर बयान दिया। उन्होंने कहा कि फैसला सही समय पर होगा। विधानसभा चुनाव से पहले यह बयान इसलिए अहम है क्योंकि गठबंधन की तस्वीर अभी साफ़ नहीं है और कार्यकर्ता इसका इंतज़ार कर रहे हैं।'
const up = Array.from({ length: 8 }, (_, i) => ({ id: String(i), title: `लखनऊ में अखिलेश यादव का बयान ${i}`, text: 'समाजवादी पार्टी के अध्यक्ष अखिलेश यादव ने लखनऊ में कहा' }))
const other = [{ id: 'as', title: 'हिमंत बिस्वा सरमा ने असम के मतदाताओं पर कहा', text: 'गुवाहाटी में मुख्यमंत्री ने कहा' }]
const story = (id: string) => ({ id, headline: 'गठबंधन पर अखिलेश यादव का बयान', speaker: 'अखिलेश यादव', post: 'सपा अध्यक्ष', script })

test('UP stories with full scripts pass; a story from another state is dropped even if the model picks it', () => {
  const raw = { stories: [story('as'), ...up.slice(0, 7).map((c) => story(c.id))], rundown: ['as', '0', '1', '2'], intro: 'नमस्कार। आज के बुलेटिन में अखिलेश यादव का बयान।', outro: 'आपकी क्या राय है?' }
  const p = checkBulletin(raw, [...other, ...up])
  assert.equal(p?.stories.length, 7)
  assert.ok(!p?.stories.some((s) => s.id === 'as'))
  assert.deepEqual(p?.rundown, ['0', '1', '2'])
})

test('too few UP stories, short scripts or an agency name: no bulletin', () => {
  assert.equal(checkBulletin({ stories: up.slice(0, MIN_STORIES - 1).map((c) => story(c.id)) }, up), null)
  assert.equal(checkBulletin({ stories: up.map((c) => ({ ...story(c.id), script: 'छोटा।' })) }, up), null)
  assert.equal(checkBulletin({ stories: up.map((c) => ({ ...story(c.id), script: `${script} IANS` })) }, up), null)
})

test('unsupported scripts are dropped, and the welcome goes when a rundown story goes', () => {
  const p = checkBulletin({ stories: up.map((c) => story(c.id)), rundown: ['0', '1', '2'], intro: 'नमस्कार। आज की खबरें।', outro: 'आपकी राय?' }, up)!
  const f = applyBulletinFacts(p, { supported: [false, true, true, true, true, true, true, true] })
  assert.equal(f?.stories.length, 7)
  assert.equal(f?.intro, '')
  assert.equal(applyBulletinFacts(p, { supported: [true, true, false, false, false, true, true, true] }), null)
  assert.match(bulletinFactPrompt(p, up).user, /SCRIPT:/)
  assert.match(bulletinPrompt(up).system, /ABOUT UTTAR PRADESH/)
  assert.match(bulletinPrompt(up).system, /DIFFERENT speaker/)
  assert.doesNotMatch(bulletinPrompt(up).system, /rejected by the producer/)
  assert.match(bulletinPrompt(up, 'two stories from one press meet').system, /rejected by the producer for these reasons, so choose and write differently: two stories from one press meet/)
})
