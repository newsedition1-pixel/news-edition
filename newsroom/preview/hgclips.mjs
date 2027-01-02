// Preview branch only: fetches the anchor clips already made and paid for (GET only, nothing is made or charged) and the balance.
import { mkdirSync, writeFileSync } from 'node:fs'
const H = { 'x-api-key': process.env.HEYGEN_API_KEY }
const get = async (p) => { const r = await fetch(`https://api.heygen.com${p}`, { headers: H }); const t = await r.text(); if (!r.ok) console.log(`check ${p} ${r.status} ${t.slice(0, 200)}`); return r.ok ? JSON.parse(t) : {} }
mkdirSync('out/pv', { recursive: true })
const me = await get('/v3/users/me')
console.log(`check wallet: ${me.data?.wallet?.remaining_balance}`)
const list = (await get('/v3/videos?limit=10')).data ?? []
let n = 0
for (const v of list) {
  const at = new Date((v.created_at ?? 0) * 1000).toISOString()
  console.log(`check video ${at} ${v.status} ${v.duration}`)
  if (at < '2027-01-02T12:00' || !v.video_url || n >= 4) continue
  const r = await fetch(v.video_url)
  if (r.ok) writeFileSync(`out/pv/hg-${at.slice(11, 19).replaceAll(':', '')}.mp4`, Buffer.from(await r.arrayBuffer())), n++
}
console.log(`check got ${n}`)
