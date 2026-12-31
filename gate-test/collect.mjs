// Test only: measures already published videos and keeps what the gate would send, for a preview run. Posts nothing.
import { writeFileSync, readFileSync, mkdirSync } from 'node:fs'
import { measure, contactSheets, soundTrack } from '../newsroom/pipeline/quality.mjs'
mkdirSync('out-gate', { recursive: true })
const cases = JSON.parse(readFileSync('gate-test/cases.json', 'utf8'))
const one = async (c) => {
  try {
    const r = await fetch(c.url); if (!r.ok) throw new Error(`download ${r.status}`)
    const f = `/tmp/${c.name}.mp4`; writeFileSync(f, Buffer.from(await r.arrayBuffer()))
    const m = measure(f)
    writeFileSync(`out-gate/${c.name}.json`, JSON.stringify({ meta: c.meta, measured: m, sheets: contactSheets(f, m, c.meta.kind), audio: soundTrack(f, m) }))
    console.log(c.name, JSON.stringify(m))
  } catch (e) { console.log('FAILED', c.name, e.message) }
}
for (const c of cases) await one(c)
