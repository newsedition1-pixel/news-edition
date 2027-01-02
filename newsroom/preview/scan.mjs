/** Preview branch only (never merged): what the IANS wire has now, to choose the sample's story. Reads only, posts nothing. */
import { signIn, setLog } from '../ians/wire.mjs'
import { listItems, readClip, looksThirdParty } from '../ians/pick.mjs'
setLog((s) => console.log(s))
const API = 'https://cms.iansnews.in/api'
const t = await signIn()
const get = async (qs) => {
  for (let i = 0; i < 4; i++) {
    try {
      const r = await fetch(`${API}/elastic/video/list/?${qs}`, { headers: { Authorization: `Bearer ${t}` }, signal: AbortSignal.timeout(30000) })
      if (!r.ok) return { err: r.status }
      return await r.json()
    } catch { await new Promise((x) => setTimeout(x, 5000 * (i + 1))) }
  }
  return { err: 'net' }
}
const seen = new Set()
const now = Date.now()
for (const base of ['page=', 'language=hindi&page=', 'language=hindi&tags=short_videos&page=']) for (let p = 1; p <= 8; p++) {
  const items = listItems(await get(base + p))
  for (const it of items) {
    if (seen.has(it.id)) continue
    seen.add(it.id)
    const c = readClip(it)
    const at = c?.at ?? null
    if (at && now - at > 40 * 3600e3) continue
    const dur = it.duration ?? it.video_duration ?? it.length ?? ''
    console.log(`ITEM ${it.id} | ${at ? new Date(at + 19800000).toISOString().slice(5, 16) : '?'} | ${dur} | ${c ? c.name : 'NOCLIP'} | ${looksThirdParty(JSON.stringify(it)) ? 'THIRD' : ''} | ${(it.title ?? '').slice(0, 170)} | ${String(it.description ?? '').replace(/\s+/g, ' ').slice(0, 260)}`)
  }
}
