// Preview branch only: the agency clips of the refused 9:30 PM package of 2 Jan 2027 and the anchor clip already paid for (GET only). Posts nothing, makes nothing.
import { mkdirSync, writeFileSync } from 'node:fs'
import { fileOk, listSearch, listShorts, signIn } from '../ians/wire.mjs'
import { readClip } from '../ians/pick.mjs'
mkdirSync('out/pv', { recursive: true })
const H = { 'x-api-key': process.env.HEYGEN_API_KEY }
const get = async (p) => { const r = await fetch(`https://api.heygen.com${p}`, { headers: H }); return r.ok ? r.json() : {} }
console.log(`check wallet: ${(await get('/v3/users/me')).data?.wallet?.remaining_balance}`)
for (const v of (await get('/v3/videos?limit=4')).data ?? []) {
  const at = new Date((v.created_at ?? 0) * 1000).toISOString()
  console.log(`check video ${at} ${v.status} ${v.duration}`)
  if (at > '2027-01-02T15:00' && v.video_url) writeFileSync(`out/pv/hg-${at.slice(11, 19).replaceAll(':', '')}.mp4`, Buffer.from(await (await fetch(v.video_url)).arrayBuffer()))
}
const wire = await signIn()
const all = [...(await listShorts(wire)), ...(await listShorts(wire, 2).catch(() => [])), ...(await listSearch(wire, 'नेहा बोरा').catch(() => []))].map(readClip).filter(Boolean)
const meta = {}; let n = 0
for (const c of all.filter((c, i) => /नेहा बोरा/.test(c.title + c.text) && all.findIndex((x) => x.name === c.name) === i).slice(0, 4)) {
  let f = null; for (const u of c.files) if (await fileOk(u).catch(() => false)) { f = u; break }
  if (!f) continue
  const id = `40000${n++}`; writeFileSync(`out/pv/${id}.mp4`, Buffer.from(await (await fetch(f)).arrayBuffer())); meta[id] = { title: c.title, text: c.text, name: c.name, at: c.at }; console.log('check', id, c.title)
}
writeFileSync('out/pv/meta.json', JSON.stringify(meta, null, 1))
