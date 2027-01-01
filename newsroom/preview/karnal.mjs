/** Preview branch only: see karnal.sh. */
import { writeFileSync, copyFileSync, existsSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { signIn, setLog, listHaryana, fileOk, inspect } from '../ians/wire.mjs'
import { readClip, looksThirdParty } from '../ians/pick.mjs'
import { haryanaStories, hasByte, peopleOn, shotsFrom, tightQuote } from '../ians/haryana.mjs'
import { cleanShots, cutsOf, plainFault, quietOf, speakerCrop, storyFile, withoutHeads, withoutPlates } from '../ians/haryana-package.mjs'
import { speak, signoffVoice } from '../ians/anchor.mjs'
import { measure, soundParts } from '../pipeline/quality.mjs'
setLog((s) => console.log(s))
const clips = (await listHaryana(await signIn())).map(readClip).filter(Boolean).filter((c) => !looksThirdParty(`${c.title}\n${c.text}`))
const all = haryanaStories(clips, [], Date.now(), 60, true)
for (const c of all.slice(0, 8)) console.log('STORY', c.score, c.place, c.title, '|', c.reasons.join(', '), '| byte', hasByte(c), '| people:', peopleOn(c, clips)?.title ?? 'none')
const c = all.find((x) => /करनाल/.test(x.title) && /फायरिंग/.test(x.title))
console.log('TEXT', c.text)
let file; for (const u of c.files) if (await fileOk(u).catch(() => false)) { file = u; break }
writeFileSync('out/k.mp4', Buffer.from(await (await fetch(file)).arrayBuffer()))
const { dur } = inspect('out/k.mp4')
const quiet = quietOf('out/k.mp4')
console.log('DUR', dur, 'QUIET', JSON.stringify(quiet))
const parts = soundParts('out/k.mp4', measure('out/k.mp4'), 5).map((p) => [p.start, p.end])
console.log('PARTS', JSON.stringify(parts))
// The quote the run chose: about 10 s, starting with a long silence.
const at = parts.findIndex(([a]) => Math.abs(a - 35.92) < 0.1)
console.log('QUOTE PART', at)
const lines = ['करनाल में नमस्ते चौक के पास शराब के ठेके के बाहर फायरिंग हुई। पुलिस के मुताबिक, बाइक पर आए दो युवकों ने करीब चार राउंड फायर किए और मौके से चले गए।', 'सूचना मिलते ही पुलिस की कई टीमें मौके पर पहुंचीं। करनाल के एसपी भी घटनास्थल पर पहुंचे और मामले की जानकारी ली।', 'पुलिस को मौके से तीन खाली खोल और एक जिंदा कारतूस मिले हैं। फायरिंग और बाइक के बारे में करनाल के एसपी करण गोयल ने बताया।', 'एसपी के मुताबिक, फायरिंग में किसी को चोट नहीं लगी। पुलिस को कुछ सुराग मिले हैं और उन पर काम किया जाएगा।']
let b = null
if (at >= 0) {
  const start = parts[at][0]
  const end = parts.filter(([, e]) => e - start <= 10.6).at(-1)[1]
  const raw = { clip: 0, start, end, role: 'official', headline: 'करण गोयल, एसपी, करनाल: “सीसीटीवी में बाइक दिखी”', captions: [] }
  b = tightQuote(raw, quiet)
  console.log('RAW', start, end, 'TIGHT', b && [b.start, b.end])
  if (!b) { const e2 = parts.find(([, e]) => e - start > 12)?.[1]; console.log('longer', e2, e2 && tightQuote({ ...raw, end: e2 }, quiet)) }
}
const bytes = [null, null, b, null]
const taken = [[35.92, 45.92]]
const before = withoutHeads('out/k.mp4', cleanShots('out/k.mp4', shotsFrom(cutsOf('out/k.mp4'), dur, taken)))
console.log('BEFORE', JSON.stringify(before))
let shots = withoutPlates('out/k.mp4', before)
console.log('SHOTS', JSON.stringify(shots))
if (b) b.crop = speakerCrop('out/k.mp4', b)
const voices = []
for (const [i, t] of lines.entries()) { const f = `out/k-vo${i}.mp3`; voices.push({ file: f, seconds: await speak(t, f) }) }
const signoff = (await signoffVoice()) ?? ''
const story = storyFile({ hook: 'करनाल में ठेके के बाहर फायरिंग', headline: 'करनाल में शराब के ठेके के बाहर फायरिंग', outro: 'इस घटना पर आप क्या कहेंगे?', lines, bytes }, voices, shots, ['out/k.mp4', ''], c.place, existsSync(signoff) ? signoff : '')
writeFileSync('out/pv/karnal-story.json', JSON.stringify(story, null, 1))
execFileSync('python3', ['ians/ians_story.py', 'out/pv/karnal-story.json', 'out/reel.mp4'], { stdio: 'inherit' })
const m = measure('out/reel.mp4')
console.log('MEASURE', JSON.stringify(m), 'FAULT', plainFault(m) || 'none')
copyFileSync('out/reel.mp4', 'out/pv/karnal.mp4')
