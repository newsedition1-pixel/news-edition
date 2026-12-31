/** Preview branch only: how many Haryana stories IANS carries, by district name. Reads the list only, posts nothing. */
import { signIn, setLog } from '../ians/wire.mjs'
import { listItems } from '../ians/pick.mjs'
setLog((s) => console.log(s))
const t = await signIn()
const get = async (q, p) => {
  for (let i = 0; i < 3; i++) {
    try {
      const r = await fetch(`https://cms.iansnews.in/api/elastic/video/list/?query=${encodeURIComponent(q)}&page=${p}`, { headers: { Authorization: `Bearer ${t}` }, signal: AbortSignal.timeout(20000) })
      return r.ok ? await r.json() : {}
    } catch { await new Promise((x) => setTimeout(x, 2000)) }
  }
  return {}
}
const qs = ['haryana', 'हरियाणा', 'गुरुग्राम', 'gurugram', 'फरीदाबाद', 'faridabad', 'सोनीपत', 'sonipat', 'पानीपत', 'panipat', 'करनाल', 'karnal', 'रोहतक', 'rohtak', 'हिसार', 'hisar', 'अंबाला', 'ambala', 'कुरुक्षेत्र', 'kurukshetra', 'सिरसा', 'sirsa', 'भिवानी', 'bhiwani', 'झज्जर', 'jhajjar', 'पंचकूला', 'panchkula', 'यमुनानगर', 'yamunanagar', 'रेवाड़ी', 'rewari', 'जींद', 'jind', 'कैथल', 'kaithal', 'पलवल', 'palwal', 'नूंह', 'nuh', 'मेवात', 'फतेहाबाद', 'महेंद्रगढ़', 'चरखी दादरी', 'बहादुरगढ़', 'मानेसर', 'नायब सैनी', 'nayab saini', 'saini', 'हुड्डा', 'hooda', 'अनिल विज', 'anil vij', 'शैलजा', 'selja', 'चौटाला', 'chautala', 'विनेश फोगाट', 'vinesh', 'चंडीगढ़', 'chandigarh', 'surajkund', 'सूरजकुंड']
const seen = new Map()
const jobs = qs.flatMap((q) => [1, 2, 3].map((p) => [q, p]))
for (let i = 0; i < jobs.length; i += 8) await Promise.all(jobs.slice(i, i + 8).map(async ([q, p]) => {
  for (const it of listItems(await get(q, p))) if (String(it.created_at) >= '2026-12-01' && !seen.has(it.id)) seen.set(it.id, { q, at: it.created_at, title: it.title, d: String(it.description ?? '').slice(0, 300), lang: it.language, tags: (it.tags ?? []).map((x) => x.slug).join(','), raw: it.video_duration })
}))
for (const v of [...seen.values()].sort((a, b) => (a.at < b.at ? 1 : -1))) console.log('ITEM', JSON.stringify(v))
