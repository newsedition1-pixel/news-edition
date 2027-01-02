import test from 'node:test'
import assert from 'node:assert/strict'
import { contextText, decide, deskPrompt, keptDesks, desksFor, needsFrames, readDesk, systemPrompt, type Desk, type DeskVerdict } from './desks'
import { checkMeasured, checkWords, isEcho, longestSpeechGap, parseQualityLog, addQualityEntry, readMeasured, readMeta, repeatedLine, type Heard, type Measured, type VideoMeta } from './qualityPure'

const measured: Measured = { duration: 60, width: 1080, height: 1920, fps: 30, hasAudio: true, audioDuration: 60, kbps: 2500, black: [], frozen: [], silent: [], cuts: 3, lufs: -15, peak: -1 }
const meta = (o: Partial<VideoMeta> = {}): VideoMeta => ({ id: 'ians-pkg-1', kind: 'package', title: 'आज UP में क्या हुआ: तुलना पर किसने क्या कहा?', description: '', caption: '', subject: 'सिर्फ़ उत्तर प्रदेश की ख़बरें', script: [{ headline: 'एक', narration: '' }, { headline: 'दो', narration: '' }], source: '', attempt: 1, repairs: [], carry: '', ...o })
const ok = { score: 8, problems: [] }
const story = { ...ok, stories: [{ n: 1, about: 'a', belongs: true }], quotes: [], title_ok: true, clear: true, variety: true, better_title: '' }
const good: Record<Desk, unknown> = { story, edit: { ...ok, complete: true }, language: { ...ok, screen: [] }, look: ok, final: { pass: true, why: 'Clear and well made.', scores: { look: 8, story: 7, words: 8, worth: 7 } } }
const read = (d: Desk, m: VideoMeta, over: object = {}) => readDesk(d, m, JSON.stringify({ ...(good[d] as object), ...over }))
const all = (m: VideoMeta, over: Partial<Record<Desk, object>> = {}) => [...desksFor(m.kind), 'final' as const].map((d) => read(d, m, over[d]))
const none = { reasons: [], fixes: {} }

test('a video every desk and the final editor pass goes out', () => {
  const d = decide(meta(), none, none, all(meta()))
  assert.equal(d.pass, true)
  assert.deepEqual(Object.keys(d.desks), ['story', 'edit', 'language', 'look', 'final'])
})

test('each desk alone can stop a video, with its reason', () => {
  const cases: [Desk, object, string][] = [
    ['story', { variety: false }, 'variety'],
    ['story', { quotes: [{ text: 'मुगल को धक्का देकर निकालना है', spoken: 'no' }] }, 'quote'],
    ['story', { stories: [{ n: 2, about: 'Assam', belongs: false }] }, 'subject'],
    ['story', { problems: [{ kind: 'fact', severity: 'block', what: 'The voice says 175, the screen says 75.' }] }, 'fact'],
    ['edit', { problems: [{ kind: 'cut', severity: 'block', where: '0:19', what: 'The first speaker is cut off in a list of names.' }] }, 'cut'],
    ['edit', { problems: [{ severity: 'block', what: 'A fault without a kind is taken seriously.' }] }, 'edit'],
    ['edit', { complete: false }, 'cut-off'],
    ['language', { screen: [{ at: '0:20', text: 'राजनाद', wrong: 'राजनाथ' }, { at: '0:27', text: 'साथ करा है', wrong: 'meaningless' }] }, 'captions'],
    ['language', { screen: [{ at: '0:20', text: 'राहुल गंभी', wrong: 'राहुल गांधी', name: true }] }, 'captions'],
    ['look', { score: 4 }, 'low-score'],
    ['final', { pass: false, fault: 'unsafe', why: 'A victim can be recognised.' }, 'final'],
    ['final', { scores: { look: 8, story: 4, words: 6, worth: 4 } }, 'final'],
    ['final', { scores: { look: 7, story: 5, words: 5, worth: 5 } }, 'final'],
  ]
  for (const [desk, over, code] of cases) {
    const d = decide(meta(), none, none, all(meta(), { [desk]: over }))
    assert.equal(d.pass, false, `${desk} ${code}`)
    assert.ok(d.reasons.some((r) => r.desk === desk && r.code === code), `${desk} ${code}: ${JSON.stringify(d.reasons)}`)
  }
})

test('a small fault never keeps a video back (owner 2 Jan 2027)', () => {
  const small: [Desk, object][] = [
    ['story', { title_ok: false }],
    ['story', { clear: false }],
    ['story', { problems: [{ kind: 'context', severity: 'block', what: 'Not said whom he answers.' }] }],
    ['edit', { problems: [{ kind: 'repeat', severity: 'block', what: 'The same photo comes twice.' }] }],
    ['look', { score: 5, problems: [{ kind: 'dull', severity: 'block', what: 'Many text cards.' }] }],
    ['final', { pass: false, why: 'Repetitive text cards.', scores: { look: 5, story: 8, words: 7, worth: 5 } }],
  ]
  for (const [desk, over] of small) {
    const d = decide(meta(), none, none, all(meta(), { [desk]: over }))
    assert.equal(d.pass, true, `${desk} ${JSON.stringify(d.reasons)}`)
    assert.ok(d.notes.length, 'it is written down')
  }
})

test('what the caller can mend is sent back once with the fix, and only the desks concerned look again', () => {
  const t = 'अरविंद सिंह गोप ने आजम खान पर सरमा को दिया जवाब'
  const m = meta({ kind: 'clip', repairs: ['title', 'captions'] })
  const plain = decide(m, none, none, all(m, { story: { title_ok: false, better_title: t } }))
  assert.deepEqual([plain.pass, plain.repair, plain.fixes.title], [false, true, t])
  // The same answer when the title was already changed: small, so it goes out.
  const again = meta({ kind: 'clip', repairs: ['captions'] })
  assert.equal(decide(again, none, none, all(again, { story: { title_ok: false, better_title: t } })).pass, true)

  const wrong = { screen: [{ at: '0:03', text: 'हम भाई के संघर्ष', wrong: 'name', right: 'आजम भाई के संघर्ष', name: true }] }
  const v = all(m, { language: wrong })
  const d = decide(m, none, none, v)
  assert.equal(d.repair, true)
  assert.deepEqual(d.fixes.captions, [{ at: '0:03', text: 'हम भाई के संघर्ष', right: 'आजम भाई के संघर्ष' }])
  assert.deepEqual(keptDesks(v, d.fixes).map((x) => x.desk), ['story', 'edit', 'look'])
  assert.deepEqual(keptDesks(v, { title: t }).map((x) => x.desk), ['edit', 'look'])
  // Serious and not to be mended by this caller, or together with something nobody can mend: stopped.
  assert.deepEqual([false, false], (({ pass, repair }) => [pass, repair])(decide(again, none, none, all(again, { story: { quotes: [{ text: 'अ', spoken: 'no' }], better_title: t } }))))
  const both = decide(m, none, none, all(m, { language: wrong, edit: { complete: false } }))
  assert.deepEqual([both.pass, both.repair], [false, false])
})

test('no readable answer from any one desk means no pass', () => {
  for (const missing of ['story', 'edit', 'language', 'look', 'final'] as Desk[]) {
    const v = all(meta()).map((x) => (x?.desk === missing ? null : x))
    const d = decide(meta(), none, none, v, 'the desk took too long')
    assert.equal(d.pass, false)
    assert.equal(d.reasons[0].code, 'check-failed')
  }
  for (const d of ['story', 'edit', 'language', 'look', 'final'] as Desk[]) for (const raw of ['', 'sorry', '{}', '[]', '{"score": 8}', '{"pass": true}']) assert.equal(readDesk(d, meta(), raw), null, `${d} ${raw}`)
})

test('the final editor is not missed when the video was already stopped', () => {
  const v = all(meta(), { look: { score: 4 } }).filter((x): x is DeskVerdict => x?.desk !== 'final')
  assert.deepEqual(decide(meta(), none, none, v).reasons.map((r) => r.code), ['low-score'])
})

test('one wrong word on screen is a note, a wrong name is not, two stop the video and turn the captions off', () => {
  const one = [{ at: '0:03', text: 'माननी', wrong: 'माननीय' }]
  assert.equal(read('language', meta(), { screen: one })?.pass, true)
  const two = read('language', meta(), { screen: [...one, { at: '0:06', text: 'राजनाद', wrong: 'राजनाथ' }] })
  assert.equal(two?.pass, false)
  assert.equal(two?.fixes.dropCaptions, true)
})

test('a better title is used only when the title was the fault, and never with an agency or a link in it', () => {
  const t = 'सीतापुर में केशव मौर्य का भाषण'
  assert.equal(read('story', meta(), { better_title: t })?.fixes.title, undefined)
  assert.equal(read('story', meta(), { title_ok: false, better_title: t })?.fixes.title, t)
  assert.equal(read('story', meta(), { title_ok: false, better_title: `IANS: ${t}` })?.fixes.title, undefined)
})

test('a card has no story or edit desk; prompts name the task and the verdicts', () => {
  assert.deepEqual(desksFor('card'), ['language', 'look'])
  assert.ok(!desksFor('textcard').includes('edit'))
  const v = all(meta()).slice(0, 4) as DeskVerdict[]
  assert.match(deskPrompt('final', meta(), v), /- story: 8 of 10/)
  assert.match(systemPrompt(meta()), /never invent one/)
  assert.match(contextText(meta(), measured, [], [[0.6, 20]]), /sheet 1 at 0:00, 0:20/)
})

// ── the machine's rules, on the first UP bulletin (31 Dec 2026), which must fail ──
const S = (start: number, end: number, text: string): Heard => ({ start, end, text })
const bulletinHeard = [
  S(0, 14, 'नमस्कार, आप देख रहे हैं न्यूज़ एडिशन। अखिलेश, शमी और सरयू पुल पर चर्चा।'), S(14, 32, 'असम के मुख्यमंत्री का बयान।'), S(32, 38, 'अब अयोध्या से जहां सरयू पुल रोशनी से जगमगा उठा'),
  S(89, 165, 'कमिंग डेज में जनरल पब्लिक को भी प्रिकॉशंस लेना है।'), S(165, 200, 'अब कश्मीर का रुख करते हैं।'), S(200, 205, 'ऐसी ही खबरों के लिए न्यूज़ एडिशन को फॉलो करें। नमस्कार।'), S(205, 208, 'कमिंग डेज में जनरल पब्लिक को भी प्रिकॉशंस लेना है।'),
]
test('the first UP bulletin fails: short, unnarrated, a line repeated after the sign-off', () => {
  const m = { ...measured, duration: 208.6, audioDuration: 208.6, width: 1920, height: 1080 }
  const b = meta({ kind: 'bulletin', script: [{ headline: 'सरयू पुल', narration: 'अब अयोध्या से जहां सरयू पुल रोशनी से जगमगा उठा' }, { headline: 'गाजियाबाद', narration: '' }] })
  assert.deepEqual(checkMeasured('bulletin', m).reasons.map((r) => r.code), ['too-short'])
  const codes = checkWords(b, m, bulletinHeard).reasons.map((r) => r.code)
  for (const c of ['no-narration', 'repeated-line', 'after-sign-off', 'thin-narration', 'stories-not-explained']) assert.ok(codes.includes(c), c)
})

test('measured faults: shape, silence, black, sound', () => {
  assert.deepEqual(checkMeasured('clip', measured).reasons, [])
  const codes = (o: Partial<Measured>) => checkMeasured('clip', { ...measured, ...o }).reasons.map((r) => r.code)
  assert.deepEqual(codes({ width: 1920, height: 1080 }), ['shape'])
  assert.deepEqual(codes({ hasAudio: false }), ['no-sound'])
  assert.deepEqual(codes({ black: [[10, 12]] }), ['black-picture'])
  assert.deepEqual(codes({ lufs: -35.5 }), ['too-quiet'])
  assert.equal(checkMeasured('clip', { ...measured, lufs: -35.5 }).fixes.loudness, true)
})

test('repeats and gaps', () => {
  assert.equal(repeatedLine([S(0, 5, 'नहीं नहीं नहीं नहीं नहीं नहीं नहीं नहीं नहीं नहीं नहीं नहीं')]), null)
  assert.equal(longestSpeechGap([S(0, 10, 'a'), S(30, 60, 'b')], 60).seconds, 20)
})

test('a transcript that only echoes the hint is spotted', () => {
  const hint = 'आज यूपी में क्या हुआ: अखिलेश-औरंगजेब तुलना पर किसने क्या कहा?'
  assert.equal(isEcho('आज यूपी में क्या हुआ: अखिलेश औरंगजेब तुलना पर किसने क्या कहा?', hint), true)
  assert.equal(isEcho('अखिलेश यादव ने अपने पिता को हटाकर शासन प्राप्त किया था', hint), false)
})

test('bad input is refused; the log keeps the newest first', () => {
  assert.equal(readMeta({ id: '../x', kind: 'clip', title: 'x' }), null)
  assert.equal(readMeta({ id: 'x', kind: 'movie', title: 'x' }), null)
  assert.equal(readMeasured({ duration: 0 }), null)
  const e = { at: 'now', id: 'x', kind: 'clip', title: 't', attempt: 1, pass: false, desks: {}, reasons: ['r'] }
  assert.equal(parseQualityLog(JSON.stringify(addQualityEntry([], e)))[0].id, 'x')
  assert.deepEqual(parseQualityLog('nonsense'), [])
})

test('the story desk sees the frames when the screen, not the voice, tells the story', () => {
  const talk = [{ start: 0, end: 60, text: 'शब्द '.repeat(80) }]
  assert.equal(needsFrames('story', 'package', talk), false)
  assert.equal(needsFrames('story', 'clip', []), true)
  assert.equal(needsFrames('story', 'textcard', talk), true)
  assert.equal(needsFrames('look', 'package', talk), true)
})

test('a bulletin as long as the passed sample 6 (4:43) is not too short', () => {
  const m = { ...measured, duration: 283, audioDuration: 283, width: 1920, height: 1080 }
  assert.deepEqual(checkMeasured('bulletin', m).reasons.map((r) => r.code), [])
})
