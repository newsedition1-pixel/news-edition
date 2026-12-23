// Temporary: why did these leaders get no photo? Prints what Wikidata returns.
const UA = 'NewsEditionBot/1.0 (https://newsedition.in/editorial-policy)'
const get = async (u) => (await fetch(u, { headers: { 'User-Agent': UA } })).json()
const names = [['नरेंद्र मोदी', 'Narendra Modi'], ['प्रधानमंत्री नरेंद्र मोदी', 'Narendra Modi'], ['मोहन भागवत', 'Mohan Bhagwat'], ['जॉन ब्रिटास', 'John Brittas'], ['इकरा हसन', 'Ikra Hasan'], ['मदन राठौर', 'Madan Rathore']]
for (const [hi, en] of names) {
  console.log('=====', hi, en)
  for (const [q, l] of [[en, 'en'], [hi, 'hi']]) {
    const s = await get(`https://www.wikidata.org/w/api.php?action=wbsearchentities&format=json&type=item&limit=6&language=${l}&uselang=${l}&search=${encodeURIComponent(q)}`)
    console.log(l, q, '->', (s.search ?? []).map((r) => `${r.id} ${r.label} | ${r.description ?? ''}`).join(' || '))
  }
}
for (const id of ['Q1058', 'Q1285516', 'Q6251734', 'Q66711563', 'Q58451224']) {
  const e = await get(`https://www.wikidata.org/w/api.php?action=wbgetentities&format=json&props=claims|descriptions|labels|aliases&languages=en|hi&ids=${id}`)
  const ent = e.entities[id]
  console.log('#', id, ent.labels?.en?.value, '/', ent.labels?.hi?.value, '|', ent.descriptions?.en?.value, '|', (ent.aliases?.en ?? []).map((a) => a.value).join(', '))
  for (const c of ent.claims?.P18 ?? []) {
    const file = c.mainsnak.datavalue.value
    const r = await get(`https://commons.wikimedia.org/w/api.php?action=query&format=json&prop=imageinfo&iiprop=url|extmetadata|mime|size&iiurlwidth=1200&titles=${encodeURIComponent('File:' + file)}`)
    const info = Object.values(r.query.pages)[0].imageinfo?.[0]
    console.log('  P18', file, info?.mime, info?.width, info?.extmetadata?.LicenseShortName?.value)
  }
}
