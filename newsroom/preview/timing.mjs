// Preview branch only: how long the new reading and blurring take on GitHub's machine, with the 5:30 PM story's own clips. Nothing paid, nothing posted.
import { execFile, execFileSync } from 'node:child_process'
import { promisify } from 'node:util'
import { mkdirSync, writeFileSync } from 'node:fs'
import { fileOk, listShorts, signIn } from '../ians/wire.mjs'
import { readClip } from '../ians/pick.mjs'
import { groupOf, needsBlur, tvStories } from '../ians/tv.mjs'
const run = promisify(execFile)
const t0 = Date.now(); const at = (s) => console.log(`check ${((Date.now() - t0) / 60000).toFixed(1)} min: ${s}`)
mkdirSync('out', { recursive: true })
const wire = await signIn()
const clips = [...(await listShorts(wire)), ...(await listShorts(wire, 2).catch(() => []))].map(readClip).filter((c) => c?.at && Date.now() - c.at < 10 * 3600e3)
const main = clips.find((c) => /पेंटागन/.test(c.title)) ?? tvStories(clips, { kind: 'pair', blur: true })[0].clips[0]
const group = groupOf(main, clips)
at(`${clips.length} clips; story of ${group.length}: blur ${group.some(needsBlur)}`)
const media = []
for (const c of group) { let f = null; for (const u of c.files) if (await fileOk(u).catch(() => false)) { f = u; break } if (!f) continue; const p = `out/t${media.length}.mp4`; writeFileSync(p, Buffer.from(await (await fetch(f)).arrayBuffer())); media.push([p, Number(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', p]))]) }
at(`downloaded ${media.map((m) => m[1].toFixed(0)).join(' + ')} s`)
process.env.OMP_THREAD_LIMIT = '1'; process.env.OPENCV_FOR_THREADS_NUM = '1'
const lists = await Promise.all(media.map(async ([p, d], n) => JSON.parse((await run('node', ['ians/tv-shots.mjs', p, String(d), String(n), '16'], { maxBuffer: 1 << 24 })).stdout)))
at(`pictures read: ${lists.map((l) => l.length).join(' + ')} shots, ${lists.flat().filter((s) => !s.face).length} without faces`)
const todo = lists.flatMap((l, i) => l.slice(0, 4).map((s) => [media[i][0], s])); const total = todo.reduce((a, [, s]) => a + s.end - s.start + 1, 0); let k = 0; const n = todo.length
await Promise.all([0, 1, 2, 3].map(async () => { for (let x = todo.shift(); x; x = todo.shift()) { const o = `out/s${k++}`; await run('ffmpeg', ['-y', '-v', 'error', '-nostdin', '-ss', String(x[1].start), '-i', x[0], '-t', String(x[1].end - x[1].start + 1), '-c:v', 'libx264', '-crf', '15', '-preset', 'veryfast', '-c:a', 'aac', `${o}.sharp.mp4`]); await run('python3', ['ians/ians_blur.py', `${o}.sharp.mp4`, `${o}.mp4`]) } }))
at(`${n} pieces blurred, ${total.toFixed(0)} s of film`)

delete process.env.OPENCV_FOR_THREADS_NUM
const sh = JSON.stringify(lists[1].map((x) => [x.start, x.end])); const [o, nw] = ['preview/face_old.py', 'ians/ians_face.py'].map((f) => execFileSync('python3', [f, 'plates', media[1][0], sh]).toString().trim())
at(`plates old and new agree: ${o === nw} ${nw}`)
