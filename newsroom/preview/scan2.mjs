/** Preview branch only: IANS search for the Haryana stories. Reads only. */
import { signIn, setLog } from '../ians/wire.mjs'
import { listItems } from '../ians/pick.mjs'
setLog((s) => console.log(s))
const t = await signIn()
const get = async (q, p = 1, extra = '') => {
  for (let i = 0; i < 3; i++) {
    try {
      const r = await fetch(`https://cms.iansnews.in/api/elastic/video/list/?${extra}query=${encodeURIComponent(q)}&page=${p}`, { headers: { Authorization: `Bearer ${t}` }, signal: AbortSignal.timeout(20000) })
      return r.ok ? await r.json() : {}
    } catch { await new Promise((x) => setTimeout(x, 3000)) }
  }
  return {}
}
const jobs = []
for (let p = 1; p <= 12; p++) jobs.push(['haryana', p])
for (let p = 1; p <= 12; p++) jobs.push(['हरियाणा', p])
for (const q of ['असीम कुमार घोष', 'असीम घोष', 'Ashim Ghosh', 'Ashim Kumar Ghosh', 'Aseem Ghosh', 'गुलाब चंद कटारिया', 'गुलाबचंद कटारिया', 'Gulab Chand Kataria', 'Kataria governor', 'हरियाणा राज्यपाल', 'Haryana Governor', 'नायब सैनी', 'नायब सिंह सैनी', 'Nayab Saini', 'भूपेंद्र हुड्डा', 'दीपेंद्र हुड्डा', 'अनिल विज', 'कुमारी शैलजा', 'सोनीपत थार', 'करनाल', 'गुरुग्राम', 'फरीदाबाद', 'राष्ट्रपति मुर्मू हरियाणा', 'raj bhavan haryana', 'lok bhavan']) for (const p of [1, 2]) jobs.push([q, p])
const seen = new Map()
const run = async ([q, p]) => {
  const j = await get(q, p)
  const items = listItems(j)
  if (p === 1) console.log('Q', q, 'hits', j.total_hits)
  for (const it of items) if (!seen.has(it.id)) seen.set(it.id, { q, p, id: it.id, at: it.created_at, title: it.title, d: it.description, lang: it.language, tags: (it.tags ?? []).map((x) => x.slug).join(','), pv: it.video_preview, raw: it.video_duration, kw: String(it.keywords ?? '').slice(0, 150) })
}
for (let i = 0; i < jobs.length; i += 6) await Promise.all(jobs.slice(i, i + 6).map(run))
for (const v of [...seen.values()].sort((a, b) => (a.at < b.at ? 1 : -1))) console.log('ITEM', JSON.stringify(v))
