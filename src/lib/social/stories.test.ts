import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  igStoryRoom, IG_STORY_ROOM, itemIssue, mergeStoryItem, needsCaption, openSlot, parseStoryItem, parseStoryLog, planStory, putStoryEntry, sameNews, storyForm, storyKindOf, storyScore,
  STORY_EXTRA_BAR, STORY_SLOTS, STORY_TRIES, type StoryEntry, type StoryItem, type StoryNet,
} from './stories'
import { IG_REEL_HEADROOM } from '../reel/postPure'

const ist = (day: string, hm: string) => new Date(`${day}T${hm}:00+05:30`)
const D = '2027-01-02'
const item = (o: Partial<StoryItem> & { id: string }): StoryItem => ({ kind: 'clip', title: o.id, at: ist(D, '08:00').toISOString(), video: `https://x.public.blob.vercel-storage.com/reels/${o.id}.mp4`, seconds: 30, posts: { instagram: '1', facebook: '2' }, ...o })
const entry = (o: Partial<StoryEntry> & { id: string; slot: string }): StoryEntry => ({ at: ist(o.slot.slice(0, 10), o.slot.slice(11)).toISOString(), net: 'instagram', kind: 'clip', title: o.id, as: 'video', status: 'sent', score: 50, ...o })

test('story times: five a day, open for an hour, none at night', () => {
  assert.equal(STORY_SLOTS.length, 5)
  assert.equal(openSlot(ist(D, '09:05')), `${D} 09:00`)
  assert.equal(openSlot(ist(D, '09:59')), `${D} 09:00`)
  assert.equal(openSlot(ist(D, '10:05')), null)
  assert.equal(openSlot(ist(D, '12:20')), null)
  assert.equal(openSlot(ist(D, '12:35')), `${D} 12:30`)
  assert.equal(openSlot(ist(D, '22:50')), `${D} 22:00`)
  for (const h of ['23:05', '00:05', '03:00', '06:59']) assert.equal(openSlot(ist(D, h)), null)
})

test('only agency clips and packages are used, and never a post whose caption carries a credit or an AI note', () => {
  assert.equal(storyKindOf('ians-010127-ed-short-anil-rajbhar-reaction'), 'clip')
  assert.equal(storyKindOf('ians-pkg-haryana-karnal-firing-2'), 'package')
  assert.equal(storyKindOf('haryana-sonipat-thar-asi-package-20261231'), 'package')
  assert.equal(storyKindOf('topic-rohit-sharma-300th-odi-zimbabwe-20270101'), null)
  assert.equal(storyKindOf('mitchell-starc-hints-at-odi-exit-after-2027-world-cup'), null)
  // Real captions of 30 and 31 Dec 2026.
  assert.ok(needsCaption('“यह डबल इंजन की सरकार है.”\n\nफ़ोटो: Prime Minister\'s Office (GODL-India), Wikimedia Commons'))
  assert.ok(needsCaption('SpiceJet flights suspended\n\nThis video was prepared with the help of AI tools. The Hindi voiceover is AI text-to-speech.'))
  assert.ok(needsCaption('इस वीडियो में आवाज़ AI से बनाई गई है (AI-generated voice)।'))
  assert.ok(!needsCaption('महाकाल मंदिर में जूते चुराने वाला गैंग बेनकाब! दिल्ली के 3 शातिर चोर गिरफ्तार\n\nआपकी क्या राय है? कमेंट में बताइए।\n\n#NewsEdition #HindiNews'))
  assert.ok(!needsCaption('एआई समिट में PM मोदी ने क्या कहा?'))
})

test('a video up to 60 seconds goes out itself; a longer package as a picture; a longer clip not at all', () => {
  assert.equal(storyForm(item({ id: 'a', seconds: 59.5 })), 'video')
  assert.equal(storyForm(item({ id: 'a', seconds: 60 })), null)
  assert.equal(storyForm(item({ id: 'a', seconds: undefined })), null)
  assert.equal(storyForm(item({ id: 'ians-pkg-1', kind: 'package', seconds: 76 })), 'picture')
  assert.equal(storyForm(item({ id: 'newsroom-1', kind: 'package', seconds: 76, cover: 'https://c' })), 'picture')
  assert.equal(storyForm(item({ id: 'newsroom-1', kind: 'package', seconds: 76 })), null)
  assert.equal(storyForm({ id: 'b', kind: 'breaking', title: 'x', at: '', posts: {} }), 'picture')
})

test('a story only where the post is, while it is fresh, and only a big flash', () => {
  const now = ist(D, '12:35')
  assert.equal(itemIssue(item({ id: 'a', posts: { instagram: '1' } }), 'facebook', now), 'not posted here')
  assert.equal(itemIssue(item({ id: 'a', at: ist('2027-01-01', '20:00').toISOString() }), 'instagram', now), 'too old')
  assert.equal(itemIssue(item({ id: 'a', at: ist(D, '13:00').toISOString() }), 'instagram', now), 'too old')
  const flash = (reach: number) => item({ id: 'b', kind: 'breaking', video: undefined, reach, at: ist(D, '11:00').toISOString(), posts: { facebook: '9' } })
  assert.equal(itemIssue(flash(48), 'facebook', now), 'not big enough')
  assert.equal(itemIssue(flash(66), 'facebook', now), null)
  assert.equal(itemIssue(flash(66), 'instagram', now), 'not posted here')
})

test('the best: a checked-well, fresh video about UP beats an old one, a cover and a flash', () => {
  const now = ist(D, '12:35')
  const base = item({ id: 'a', title: 'डल झील जमी' })
  const s = storyScore(base, now, { quality: 8 })
  assert.ok(storyScore(base, now, { quality: 10 }) > s)
  assert.ok(storyScore({ ...base, title: 'सीतापुर में केशव मौर्य' }, now, { quality: 8 }) > s)
  assert.ok(storyScore({ ...base, at: ist(D, '02:00').toISOString() }, now, { quality: 8 }) < s)
  assert.ok(storyScore(base, now, { quality: 8, likes: 3, comments: 1 }) > s)
  assert.ok(storyScore(base, now, { quality: 8, value: 80 }) > s && storyScore(base, now, { quality: 8, value: 15 }) < s)
  assert.ok(storyScore(item({ id: 'b', kind: 'breaking', reach: 66 }), now) < s)
  assert.ok(storyScore(base, now, { quality: 8, likes: 9999 }) <= s + 20)
})

test('never the same post twice on a handle, nor the same news in another video; the other handle is its own', () => {
  const now = ist(D, '12:35')
  const slot = openSlot(now)!
  const a = item({ id: 'ians-karnal', title: 'करनाल में शराब ठेके के बाहर फायरिंग' })
  const again = item({ id: 'ians-pkg-karnal-2', kind: 'package', title: 'करनाल में ठेके के बाहर फायरिंग: SP ने क्या कहा?' })
  const other = item({ id: 'ians-dal', title: 'डल झील के कई हिस्से जमे' })
  const log = [entry({ id: a.id, title: a.title, slot: `${D} 09:00` })]
  assert.deepEqual(planStory([a, again, other], log, 'instagram', slot, now).picks.map((p) => p.item.id), ['ians-dal'])
  assert.ok(planStory([a, again, other], log, 'facebook', slot, now).picks.some((p) => p.item.id === a.id))
  // A post that was taken down, or whose picture was refused, does not come back; nor does one that may have gone out.
  for (const status of ['gone', 'refused', 'sending', 'pending'] as const) assert.deepEqual(planStory([a], [{ ...log[0], status }], 'instagram', slot, now).picks, [])
  assert.ok(sameNews('महाकाल मंदिर में जूते चुराने वाला गैंग बेनकाब', 'महाकाल मंदिर जूते चोर गैंग गिरफ्तार'))
  assert.ok(!sameNews('अखिलेश यादव ने सीट बंटवारे पर क्या कहा', 'अखिलेश यादव का योगी सरकार पर हमला'))
})

test('one story at a time of day; a failed try gives way to the next best, three times', () => {
  const now = ist(D, '12:35')
  const slot = openSlot(now)!
  const items = ['अ मथुरा मंदिर', 'आ दिल्ली कोहरा', 'इ मुंबई लोकल', 'ई पटना रैली'].map((title, i) => item({ id: `i${i}`, title }))
  assert.match(planStory(items, [entry({ id: 'z', title: 'z', slot })], 'instagram', slot, now).reason, /already/)
  const failed = (id: string) => entry({ id, title: id, slot, status: 'failed' })
  const second = planStory(items, [failed('i0')], 'instagram', slot, now)
  assert.ok(second.picks.length === 3 && !second.picks.some((p) => p.item.id === 'i0'))
  assert.match(planStory(items, Array.from({ length: STORY_TRIES }, (_, i) => failed(`i${i}`)), 'instagram', slot, now).reason, /tries failed/)
  // At the next time of day a post that failed may be tried again.
  const later = ist(D, '15:35')
  assert.equal(planStory(items, [failed('i0')], 'instagram', openSlot(later)!, later).picks.length, 4)
})

test('three a day for sure, the fourth and fifth only when they are good', () => {
  const now = ist(D, '18:35')
  const slot = openSlot(now)!
  const weak = item({ id: 'w', title: 'पुरानी क्लिप', at: ist(D, '08:00').toISOString() })
  const good = item({ id: 'g', title: 'लखनऊ में बड़ा हादसा', at: ist(D, '18:10').toISOString() })
  const two = [entry({ id: 'x', slot: `${D} 09:00` }), entry({ id: 'y', slot: `${D} 12:30` })]
  const three = [...two, entry({ id: 'z', slot: `${D} 15:30` })]
  assert.ok(storyScore(weak, now) < STORY_EXTRA_BAR && storyScore(good, now) >= STORY_EXTRA_BAR)
  assert.equal(planStory([weak], two, 'instagram', slot, now).picks.length, 1)
  assert.equal(planStory([weak], three, 'instagram', slot, now).picks.length, 0)
  assert.deepEqual(planStory([weak, good], three, 'instagram', slot, now).picks.map((p) => p.item.id), ['g'])
})

test('stories stop long before Reels do, and when Instagram will not say', () => {
  assert.ok(igStoryRoom(0) && igStoryRoom(IG_STORY_ROOM - 1))
  assert.ok(!igStoryRoom(IG_STORY_ROOM) && !igStoryRoom(null))
  assert.ok(IG_STORY_ROOM + STORY_SLOTS.length < IG_REEL_HEADROOM)
})

test('records: bad JSON is nothing, a post gains a handle, an entry replaces its own earlier state', () => {
  assert.equal(parseStoryItem('{'), null)
  assert.equal(parseStoryItem('{"id":"a"}'), null)
  assert.deepEqual(parseStoryLog('nope'), [])
  const a = item({ id: 'a', posts: { instagram: '1' } })
  assert.deepEqual(parseStoryItem(JSON.stringify(a))?.posts, { instagram: '1' })
  const m = mergeStoryItem(a, { ...a, at: ist(D, '11:00').toISOString(), posts: { facebook: '2' } })
  assert.deepEqual(m.posts, { instagram: '1', facebook: '2' })
  assert.equal(m.at, a.at)
  const sending = entry({ id: 'a', slot: `${D} 09:00`, status: 'sending' })
  const log = putStoryEntry(putStoryEntry([], sending), { ...sending, status: 'sent', ref: '7' })
  assert.equal(log.length, 1)
  assert.equal(log[0].status, 'sent')
  assert.equal(putStoryEntry(log, { ...sending, net: 'facebook' as StoryNet }).length, 2)
})
