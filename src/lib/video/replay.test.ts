import test from 'node:test'
import assert from 'node:assert/strict'
import { decide, desksFor, readDesk, type Desk } from './desks'
import type { Reason, VideoKind, VideoMeta } from './qualityPure'

/**
 * Every video the check stopped between 1 Jan 10:33 AM and 2 Jan 11:45 AM IST, and the two the owner called bad on 31 Dec, under the
 * rule of 2 Jan 2027. The faults are the ones the desks wrote down then (run logs); the kind beside each was given by hand, since the
 * desks had none at the time. 'mend' = it is put right and looked at once more; 'out' = it goes out; 'stop' = it stays stopped.
 */
type P = [desk: Desk, kind: string, what: string]
interface Row { name: string; kind: VideoKind; want: 'out' | 'mend' | 'stop'; faults?: P[]; over?: Partial<Record<Desk, object>>; rules?: string[]; title?: string }
const scores = (look: number, story: number, words: number, worth: number) => ({ final: { pass: false, why: 'recorded', scores: { look, story, words, worth } } })
const captions = { language: { screen: [{ at: '0:03', text: 'राजनाद', wrong: 'राजनाथ' }, { at: '0:09', text: 'साथ करा है', wrong: 'meaningless' }] } }
const T = 'बयान में किसने क्या कहा, पूरी बात'

const ROWS: Row[] = [
  // the two bad ones of 31 Dec
  { name: 'UP package h_v8q-Cietc', kind: 'package', want: 'stop', faults: [['edit', 'cut', 'clips cut in mid-sentence'], ['look', 'picture', 'small box with blur all round'], ['story', 'empty', 'story 1 is a list of names']], over: { story: { variety: false, quotes: [{ text: 'मुगल को धक्का देकर निकालना है', spoken: 'no' }], better_title: T }, ...captions }, title: 'आज UP में क्या हुआ: किसने क्या कहा?' },
  { name: 'UP bulletin 31 Dec', kind: 'bulletin', want: 'stop', rules: ['no-narration', 'after-sign-off', 'thin-narration', 'stories-not-explained'] },
  // serious: still stopped
  { name: 'Aadhaar text Reel: 175 said, 75 shown', kind: 'textcard', want: 'stop', faults: [['story', 'fact', '175 and 75']] },
  { name: 'Karnal, first version: 3.5 s of silence', kind: 'package', want: 'stop', rules: ['silence'] },
  { name: 'Panchayat, first version: 903.90 for 903.94', kind: 'package', want: 'stop', faults: [['story', 'fact', '903.90 for 903.94']] },
  { name: 'Panchayat 2 Jan: total does not add up', kind: 'package', want: 'stop', faults: [['story', 'fact', 'total and instalments differ']], over: { story: { score: 4 }, edit: { score: 4 } } },
  { name: 'Rajiv Rai card: another man in the photo', kind: 'card', want: 'stop', faults: [['look', 'name', 'a police officer, not the MP']], over: { look: { score: 3 } } },
  { name: 'IANS package 5:30 PM', kind: 'package', want: 'stop', faults: [['edit', 'cut', 'Pal is cut off by the sign-off']], over: { story: { quotes: [{ text: 'सीट शेयरिंग करना चाहिए', spoken: 'no' }], better_title: T } } },
  { name: 'Starc 3D: stray voice after the sign-off', kind: 'package3d', want: 'stop', faults: [['edit', 'sound', 'a stray question after the sign-off']] },
  { name: 'Roundup 9:30 PM: cut off by the sign-off', kind: 'package', want: 'stop', faults: [['edit', 'cut', "Nadvi's sentence is cut off"]], over: { story: { score: 4, title_ok: false } } },
  { name: 'UP bulletin 1 Jan: 2030 for 2027, a cut', kind: 'bulletin', want: 'stop', faults: [['story', 'fact', '2030 for 2027'], ['edit', 'cut', 'cut off after प्रदेश की जनता']], over: { look: { score: 5 } } },
  // can be mended: put right, then looked at again
  { name: 'Himanta Reel: wrong captions', kind: 'clip', want: 'mend', over: { ...captions, story: { clear: false, better_title: T } } },
  { name: 'Himanta Reel after that: starts in mid-sentence, weak all over', kind: 'clip', want: 'stop', over: scores(7, 5, 5, 5) },
  { name: 'Jagdambika Reel: wrong captions', kind: 'clip', want: 'mend', over: captions },
  { name: 'Jagdambika Reel after that: cut off in mid-sentence', kind: 'clip', want: 'stop', over: { edit: { complete: false } } },
  { name: 'Jagdambika Reel, third run: caption lines overlap', kind: 'clip', want: 'mend', faults: [['look', 'overlap', 'two caption lines overlap']] },
  { name: 'Mohibullah Reel: speaker not named in the title', kind: 'clip', want: 'mend', over: { story: { clear: false, title_ok: false, better_title: T } } },
  { name: 'Mohibullah Reel, still without his name', kind: 'clip', want: 'stop', over: scores(8, 4, 6, 4) },
  { name: 'Gop Reel: wrong captions', kind: 'clip', want: 'mend', over: captions },
  { name: 'India-US trade 3D: the title asks what is not answered', kind: 'package3d', want: 'mend', faults: [['story', 'title', 'asks when']], over: { story: { title_ok: false, better_title: T } } },
  // small: goes out
  { name: 'Gop Reel after that: background missing', kind: 'clip', want: 'out', faults: [['story', 'context', 'not said whom he answers']], over: { story: { score: 5 } } },
  { name: 'Panchayat, second version: dull', kind: 'package', want: 'out', over: scores(5, 8, 8, 5) },
  { name: 'Lucknow signals 3D: text cards', kind: 'package3d', want: 'out', over: scores(5, 8, 8, 5) },
  { name: 'Satellites 3D: text cards, one photo twice', kind: 'package3d', want: 'out', over: scores(5, 8, 7, 5) },
  { name: 'TGT-PGT 3D: text cards', kind: 'package3d', want: 'out', over: scores(5, 8, 9, 6) },
  { name: 'Gurez 3D: text cards', kind: 'package3d', want: 'out', over: scores(5, 8, 7, 5) },
  { name: 'Appliances 3D: a phrase of six words twice', kind: 'package3d', want: 'out', rules: ['repeated-line small'] },
]

const good: Record<Desk, object> = { story: { score: 8, problems: [], stories: [], quotes: [], title_ok: true, clear: true, variety: true, better_title: '' }, edit: { score: 8, problems: [], complete: true }, language: { score: 8, problems: [], screen: [] }, look: { score: 8, problems: [] }, final: { pass: true, why: 'fine', scores: { look: 8, story: 8, words: 8, worth: 8 } } }

test('the day before the rule, under the rule', () => {
  for (const r of ROWS) {
    const meta: VideoMeta = { id: 'x', kind: r.kind, title: r.title ?? 'बड़ी खबर', description: '', caption: '', subject: '', script: [], source: '', attempt: 1, repairs: r.kind === 'clip' ? ['title', 'captions', 'length'] : r.kind === 'package' ? ['title', 'captions'] : r.kind === 'package3d' ? ['title'] : [], carry: '' }
    const said: Reason[] = (r.rules ?? []).map((c) => ({ code: c.split(' ')[0], what: c, ...(c.endsWith(' small') ? { small: true } : {}) }))
    const verdicts = [...desksFor(r.kind), 'final' as const].map((d) => readDesk(d, meta, JSON.stringify({ ...good[d], ...(r.over?.[d] ?? {}), ...(d === 'final' ? {} : { problems: (r.faults ?? []).filter((f) => f[0] === d).map(([, kind, what]) => ({ kind, severity: 'block', what })) }) })))
    const d = decide(meta, { reasons: [], fixes: {} }, { reasons: said }, verdicts)
    assert.equal(d.pass ? 'out' : d.repair ? 'mend' : 'stop', r.want, `${r.name}: ${JSON.stringify(d.reasons)}`)
  }
})
