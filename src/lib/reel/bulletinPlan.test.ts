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

test('a quote is kept only when the source has those words; points are checked', () => {
  const src = up.map((c) => ({ ...c, text: 'समाजवादी पार्टी के अध्यक्ष अखिलेश यादव ने लखनऊ में कहा, “गठबंधन पर फैसला सही समय पर होगा।”' }))
  const raw = { stories: src.map((c, i) => ({ ...story(c.id), quote: i === 0 ? 'गठबंधन पर फैसला सही समय पर होगा' : 'यह बात कभी नहीं कही गई', points: ['अखिलेश यादव का बयान', 'IANS की खबर'] })) }
  const p = checkBulletin(raw, src)!
  assert.equal(p.stories[0].quote, 'गठबंधन पर फैसला सही समय पर होगा')
  assert.equal(p.stories[1].quote, '')
  assert.deepEqual(p.stories[0].points, ['अखिलेश यादव का बयान'])
})

test('site stories fill only the gap, at most two, never in the rundown', () => {
  const own = [0, 1, 2].map((i) => ({ id: `a${i}`, title: `लखनऊ में नई योजना ${i}`, text: 'उत्तर प्रदेश सरकार ने लखनऊ में योजना शुरू की' }))
  const raw = { stories: [...up.slice(0, 4).map((c) => story(c.id)), ...own.map((a) => story(a.id))], rundown: ['a0', '0', '1', '2'] }
  const p = checkBulletin(raw, up, own)!
  assert.equal(p.stories.length, MIN_STORIES)
  assert.equal(p.stories.filter((s) => s.kind === 'brief').length, 2)
  assert.deepEqual(p.rundown, ['0', '1', '2'])
  const full = checkBulletin({ stories: [...up.slice(0, 7).map((c) => story(c.id)), story('a0')] }, up, own)!
  assert.equal(full.stories.some((s) => s.kind === 'brief'), false)
  assert.match(bulletinPrompt(up, '', own).user, /ARTICLES/)
})
