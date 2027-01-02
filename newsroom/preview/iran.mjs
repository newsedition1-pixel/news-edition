// Preview branch only: the three agency clips of the 5:30 PM story of 2 Jan 2027, for a sample the owner asked to see. Posts nothing.
import { execFileSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { fileOk, listShorts, signIn } from '../ians/wire.mjs'
import { readClip } from '../ians/pick.mjs'
import { groupOf } from '../ians/tv.mjs'
mkdirSync('out/pv', { recursive: true })
const wire = await signIn()
const clips = [...(await listShorts(wire)), ...(await listShorts(wire, 2).catch(() => [])), ...(await listShorts(wire, 3).catch(() => []))].map(readClip).filter((c) => c?.at && Date.now() - c.at < 14 * 3600e3)
const main = clips.find((c) => /पेंटागन/.test(c.title)); const meta = {}; let n = 0
for (const c of groupOf(main, clips)) { let f = null; for (const u of c.files) if (await fileOk(u).catch(() => false)) { f = u; break } if (!f) continue; const id = `30000${n++}`; writeFileSync(`out/pv/${id}.mp4`, Buffer.from(await (await fetch(f)).arrayBuffer())); meta[id] = { title: c.title, text: c.text, name: c.name, at: c.at }; console.log('check', id, c.title) }
writeFileSync('out/pv/meta.json', JSON.stringify(meta, null, 1))
