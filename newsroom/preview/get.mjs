/** Preview branch only: see get.sh. */
import { readFileSync, writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { signIn, setLog, fileOk } from '../ians/wire.mjs'
import { listItems, readClip } from '../ians/pick.mjs'
setLog((s) => console.log(s))
const want = readFileSync('preview/clips.txt', 'utf8').split(/\s+/).filter(Boolean)
const t = await signIn()
const items = new Map()
for (const base of ['page=', 'language=hindi&page=', 'language=hindi&tags=short_videos&page=']) for (let p = 1; p <= 10; p++) {
  const r = await fetch(`https://cms.iansnews.in/api/elastic/video/list/?${base}${p}`, { headers: { Authorization: `Bearer ${t}` }, signal: AbortSignal.timeout(30000) }).catch(() => null)
  if (r?.ok) for (const it of listItems(await r.json())) items.set(String(it.id), it)
}
const meta = {}
await Promise.all(want.map(async (id) => {
  const it = items.get(id)
  if (!it) return console.log('not found', id)
  const c = readClip(it)
  meta[id] = { title: it.title, text: it.description, name: c.name, at: c.at }
  let file = null
  for (const u of [`https://d2lnbwhcsmj8tp.cloudfront.net/videos/${c.name.replace(/-raw\.mp4$/, '')}-raw.mp4`, ...c.files]) if (await fileOk(u).catch(() => false)) { file = u; break }
  if (!file) return console.log('no file', id)
  writeFileSync(`out/${id}.mp4`, Buffer.from(await (await fetch(file)).arrayBuffer()))
}))
writeFileSync('out/pv/meta.json', JSON.stringify(meta, null, 1))
for (const id of want) try {
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', `out/${id}.mp4`, '-vf', "scale='if(gt(iw,ih),1600,-2)':'if(gt(iw,ih),-2,1600)'", '-c:v', 'libx264', '-crf', '21', '-maxrate', '6M', '-bufsize', '12M', '-preset', 'veryfast', '-c:a', 'aac', '-b:a', '160k', `out/pv/${id}.mp4`])
  console.log(id, execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=width,height:format=duration,size', '-of', 'compact', `out/pv/${id}.mp4`]).toString().replace(/\n/g, ' '))
} catch (e) { console.log('failed', id, String(e.message).slice(0, 100)) }
