// Preview branch only: licensed Commons photos for the 3D sample (people and places). Posts nothing.
import { writeFileSync, mkdirSync } from 'node:fs'
import { isReusable, creditLine } from '../pipeline/quotephoto.mjs'
const UA = 'NewsEditionBot/1.0 (https://newsedition.in/editorial-policy)'
const wait = (ms) => new Promise((r) => setTimeout(r, ms))
const j = async (u) => {
  for (let i = 0; i < 6; i++) {
    const r = await fetch(u, { headers: { 'User-Agent': UA } }); const t = await r.text()
    try { const v = JSON.parse(t); if (!v.error) return v; console.log('api', JSON.stringify(v.error).slice(0, 120)) } catch { console.log('http', r.status) }
    await wait(4000 * (i + 1))
  }
  return {}
}
mkdirSync('out/pv', { recursive: true })
const Q = { ghosh: 'Ashim Kumar Ghosh', kataria: 'Gulab Chand Kataria', surjewala: 'Randeep Surjewala', surjewala2: 'Randeep Singh Surjewala', rb: 'Rashtrapati Bhavan', haryana_rb: 'Raj Bhavan Haryana', haryana_rb2: 'Haryana Raj Bhavan', saini: 'Nayab Singh Saini', supreme: 'Rashtrapati Bhavan Delhi evening', vidhan: 'Haryana Vidhan Sabha', assembly: 'Palace of Assembly Chandigarh', secretariat: 'Secretariat Building Chandigarh', constitution: 'Constitution of India', punjab_rb: 'Punjab Raj Bhavan', murmu: 'Droupadi Murmu' }
const meta = []
for (const [k, q] of Object.entries(Q)) {
  const s = await j(`https://commons.wikimedia.org/w/api.php?action=query&format=json&generator=search&gsrnamespace=6&gsrlimit=25&gsrsearch=${encodeURIComponent(`${q} filetype:bitmap`)}&prop=imageinfo&iiprop=url|extmetadata|mime|size&iiurlwidth=1280`)
  let n = 0; await wait(1500)
  for (const p of Object.values(s.query?.pages ?? {}).sort((a, b) => a.index - b.index)) {
    const i = p.imageinfo?.[0]; const m = Object.fromEntries(Object.entries(i?.extmetadata ?? {}).map(([a, b]) => [a, b?.value]))
    const ok = i && isReusable(m) && i.width >= 500
    console.log(k, ok ? 'OK ' : 'no ', p.title, `${i?.width}x${i?.height}`, m.LicenseShortName, String(m.DateTimeOriginal ?? '').replace(/<[^>]+>/g, '').slice(0, 30))
    if (!ok || n >= 6) continue
    const b = await fetch(i.thumburl || i.url, { headers: { 'User-Agent': UA } }); if (!b.ok) continue
    const f = `${k}-${n++}.jpg`; writeFileSync(`out/pv/${f}`, Buffer.from(await b.arrayBuffer())); meta.push({ f, title: p.title, credit: creditLine(m), date: m.DateTimeOriginal })
  }
}
writeFileSync('out/pv/meta.json', JSON.stringify(meta, null, 1))
