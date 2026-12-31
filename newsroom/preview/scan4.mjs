/** Preview branch only: Haryana politics on the IANS list, by leader. Reads the list only, posts nothing. */
import { signIn, setLog } from '../ians/wire.mjs'
import { listItems } from '../ians/pick.mjs'
setLog((s) => console.log(s))
const t = await signIn()
const get = async (qs) => {
  for (let i = 0; i < 3; i++) {
    try {
      const r = await fetch(`https://cms.iansnews.in/api/elastic/video/list/?${qs}`, { headers: { Authorization: `Bearer ${t}` }, signal: AbortSignal.timeout(20000) })
      return r.ok ? await r.json() : {}
    } catch { await new Promise((x) => setTimeout(x, 2000)) }
  }
  return {}
}
const qs = ['सुरजेवाला', 'surjewala', 'मनोहर लाल', 'manohar lal', 'खट्टर', 'khattar', 'राव इंद्रजीत', 'rao inderjit', 'कृष्ण पाल गुर्जर', 'krishan pal gurjar', 'भूपेंद्र हुड्डा', 'bhupinder hooda', 'दीपेंद्र हुड्डा', 'deepender hooda', 'नायब सिंह सैनी', 'nayab singh saini', 'अनिल विज', 'anil vij', 'कुमारी शैलजा', 'kumari selja', 'दुष्यंत चौटाला', 'dushyant chautala', 'अभय चौटाला', 'abhay chautala', 'बड़ौली', 'badoli', 'नवीन जिंदल', 'naveen jindal', 'किरण चौधरी', 'kiran choudhry', 'विनेश फोगाट', 'असीम घोष', 'गौरव गौतम', 'हरियाणा विधानसभा', 'haryana assembly', 'हरियाणा कांग्रेस', 'हरियाणा भाजपा', 'हरियाणा सरकार', 'राव नरेंद्र', 'श्याम सिंह राणा', 'आरती राव', 'श्रुति चौधरी', 'विपुल गोयल', 'कृष्ण लाल पंवार', 'जयप्रकाश', 'वरुण मुलाना', 'सतपाल ब्रह्मचारी', 'धर्मबीर सिंह']
const seen = new Map()
const jobs = qs.flatMap((q) => [[q, `query=${encodeURIComponent(q)}&page=1`], [q, `query=${encodeURIComponent(q)}&page=2`], [q + ' SHORT', `language=hindi&tags=short_videos&query=${encodeURIComponent(q)}&page=1`]])
for (let i = 0; i < jobs.length; i += 8) await Promise.all(jobs.slice(i, i + 8).map(async ([q, s]) => {
  for (const it of listItems(await get(s))) if (String(it.created_at) >= '2026-11-01' && !seen.has(it.id)) seen.set(it.id, { q, at: it.created_at, title: it.title, d: String(it.description ?? '').slice(0, 300), tags: (it.tags ?? []).map((x) => x.slug).join(','), raw: it.video_duration })
}))
for (const v of [...seen.values()].sort((a, b) => (a.at < b.at ? 1 : -1))) console.log('ITEM', JSON.stringify(v))
