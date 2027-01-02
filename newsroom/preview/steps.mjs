// Preview branch only: which step of reading a clip takes the time on GitHub's machine, and what one thread a program changes.
import { execFile, execFileSync } from 'node:child_process'
import { promisify } from 'node:util'
import { mkdirSync, writeFileSync } from 'node:fs'
import { fileOk, listShorts, signIn } from '../ians/wire.mjs'
import { readClip } from '../ians/pick.mjs'
import { groupOf } from '../ians/tv.mjs'
import { shotsFrom } from '../ians/haryana.mjs'
import { cleanShots, cutsOf, withoutHeads, withoutPlates } from '../ians/haryana-package.mjs'
const run = promisify(execFile)
mkdirSync('out', { recursive: true })
const wire = await signIn()
const clips = [...(await listShorts(wire)), ...(await listShorts(wire, 2).catch(() => []))].map(readClip).filter((c) => c?.at && Date.now() - c.at < 12 * 3600e3)
const main = clips.find((c) => /पेंटागन/.test(c.title)) ?? clips[0]
const media = []
for (const c of groupOf(main, clips)) { let f = null; for (const u of c.files) if (await fileOk(u).catch(() => false)) { f = u; break } if (!f) continue; const p = `out/t${media.length}.mp4`; writeFileSync(p, Buffer.from(await (await fetch(f)).arrayBuffer())); media.push([p, Number(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', p]))]) }
console.log('check', execFileSync('ffprobe', ['-v', 'error', '-select_streams', 'v', '-show_entries', 'stream=codec_name,width,height,r_frame_rate', '-of', 'csv=p=0', media[1][0]]).toString().trim())
const T = (n, f) => { const t = Date.now(); const r = f(); console.log(`check step ${n} ${((Date.now() - t) / 1000).toFixed(1)} s`); return r }
const sh = (m, p, s) => execFileSync('python3', ['ians/ians_shots.py', m, p, JSON.stringify(s)], { stdio: ['ignore', 'pipe', 'ignore'] })
const steps = (tag) => { const [p, d] = media[1]; const all = shotsFrom(T(`${tag} cuts`, () => cutsOf(p)), d, [], 0.1, 1.6); console.log('check shots', all.length); T(`${tag} frames`, () => sh('frames', p, all)); T(`${tag} clean`, () => cleanShots(p, all, 'out/x')); T(`${tag} heads`, () => withoutHeads(p, all)); T(`${tag} plates`, () => withoutPlates(p, all)); T(`${tag} faces`, () => sh('faces', p, all)) }
steps('default')
process.env.OMP_THREAD_LIMIT = '1'; process.env.OPENCV_FOR_THREADS_NUM = '1'
steps('one thread')
const t = Date.now()
await Promise.all(media.map(([p, d], n) => run('node', ['ians/tv-shots.mjs', p, String(d), String(n)], { maxBuffer: 1 << 24 })))
console.log(`check together, one thread each: ${((Date.now() - t) / 1000).toFixed(0)} s`)
