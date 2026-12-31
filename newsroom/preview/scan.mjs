/** Preview branch only (never merged): lists what the IANS wire has on Haryana. Reads only, posts nothing. */
import { signIn, setLog } from '../ians/wire.mjs'
import { listItems, readClip } from '../ians/pick.mjs'
setLog((s) => console.log(s))
const API = 'https://cms.iansnews.in/api'
const t = await signIn()
const HR = /(हरियाणा|हरियाणवी|गुरुग्राम|गुड़गांव|फरीदाबाद|रोहतक|हिसार|करनाल|पानीपत|अंबाला|कुरुक्षेत्र|सोनीपत|सिरसा|भिवानी|झज्जर|पंचकूला|यमुनानगर|रेवाड़ी|जींद|कैथल|पलवल|नूंह|मेवात|फतेहाबाद|महेंद्रगढ़|नारनौल|चरखी|दादरी|सैनी|हुड्डा|हूडा|खट्टर|चौटाला|सैलजा|शैलजा|सुरजेवाला|विज|दुष्यंत|कटारिया|असीम घोष|haryana|gurugram|gurgaon|faridabad|rohtak|hisar|karnal|panipat|ambala|kurukshetra|sonipat|sirsa|bhiwani|jhajjar|panchkula|yamunanagar|rewari|jind|kaithal|palwal|nuh|mewat|saini|hooda|khattar|chautala|selja|surjewala|kataria|ghosh|phogat|chandigarh|चंडीगढ़)/i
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
const show = (it, tag) => {
  const id = it.id ?? it.slug
  if (seen.has(id)) return
  seen.add(id)
  const c = readClip(it)
  const keep = {}
  for (const [k, v] of Object.entries(it)) keep[k] = typeof v === 'string' ? v.slice(0, k === 'description' ? 700 : 260) : v
  console.log('ITEM', tag, JSON.stringify({ ...keep, _at: c?.at ? new Date(c.at).toISOString() : null }).slice(0, 2200))
}
let first = true
for (const qs of ['page=1', 'language=hindi&page=1', 'language=english&page=1', 'language=hindi&search=haryana&page=1', 'language=hindi&q=haryana&page=1', 'search=haryana&page=1', 'q=haryana&page=1', 'query=haryana&page=1', 'keyword=haryana&page=1', 'keywords=haryana&page=1', 'tags=haryana&page=1', 'title=haryana&page=1', 'search=हरियाणा&page=1']) {
  const j = await get(qs)
  const items = listItems(j)
  console.log('QUERY', qs, 'hits', j.total_hits, 'pages', j.total_pages, 'items', items.length, j.err ?? '', '| first:', (items[0]?.title ?? '').slice(0, 90))
  if (first && items[0]) { console.log('SAMPLE', JSON.stringify(items[0]).slice(0, 3000)); first = false }
  for (const it of items) if (HR.test(JSON.stringify(it))) show(it, qs)
}
for (const base of ['language=hindi&tags=short_videos', 'language=hindi', 'language=english']) {
  const perDay = {}
  for (let p = 1; p <= (base.includes('short') ? 25 : 45); p++) {
    const items = listItems(await get(`${base}&page=${p}`))
    if (!items.length) break
    for (const it of items) {
      const m = JSON.stringify(it)
      const at = readClip(it)?.at ?? Date.parse(it.created_at ?? it.published_at ?? it.date ?? '')
      const d = at ? new Date(at + 19800000).toISOString().slice(0, 10) : 'x'
      perDay[d] ??= [0, 0]; perDay[d][0]++
      if (HR.test(m)) { perDay[d][1]++; show(it, `${base} p${p}`) }
    }
  }
  console.log('PERDAY', base, JSON.stringify(perDay))
}
