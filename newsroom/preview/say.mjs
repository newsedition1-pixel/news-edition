// Preview branch only: the narrator's lines for the sample the owner asked to see (same voice and model as the package code). Keyed by the line's number.
import { mkdirSync, readFileSync } from 'node:fs'
import { speak } from '../ians/anchor.mjs'
mkdirSync('out/pv', { recursive: true })
let all = 0
for (const [i, text] of JSON.parse(readFileSync('preview/lines.json', 'utf8')).entries()) {
  const s = await speak(text, `out/pv/line${i}.mp3`, { voice: 'y2H4TwIU5I2L0JXOdBeX', model: 'eleven_v4', settings: null, onCost: (n) => { all += n } })
  console.log(`check line ${i}: ${text.length} characters, ${s} s`)
}
console.log(`check credits ${all}`)
