/**
 * A real, reuse-allowed photo of a named public figure for the statement cards (owner 22 Dec 2026: "sabhi photo original honi
 * chahiye"). The photo is the one Wikidata lists as the person's own image (property P18), hosted on Wikimedia Commons, and it is
 * used only when Commons says its licence allows reuse (public domain, CC0, CC BY, CC BY-SA, or the Government Open Data Licence
 * India). Nothing is generated or redrawn, no photo is taken from another outlet or social account, and a person with no such photo
 * gets a card without one. The credit line that the licence asks for goes into the post's caption.
 */
const UA = 'NewsEditionBot/1.0 (https://newsedition.in/editorial-policy)'
const log = (...a) => console.log('[quotes]', ...a)

/** Licences Commons states that allow reuse in a news post. Anything else (fair use, non-free, NC, ND) is refused. */
export const FREE_LICENCE_RE = /^(public domain|pd\b.*|cc0.*|cc by(-sa)? \d(\.\d)?( [a-z]{2,5})?|godl-india)$/i
/** Wikidata items of people who make statements in the news: politicians, officials, judges, business and sports figures. */
const PUBLIC_ROLE_RE = /politician|minister|chief minister|member of|leader|president|prime minister|governor|party|spokesperson|official|judge|diplomat|ambassador|businessperson|executive|cricketer|athlete|actor|actress|activist|economist|civil servant|राजनेता|मंत्री|नेता/i

/** File names of photos with more than one person in them. */
export const GROUP_FILE_RE = /\b(with|and|meets?|meeting|calls? on|receiv\w*|greets?|delegation|group|along|together|ceremony|swearing)\b|\s&\s|\bदौरान\b/i

const strip = (html = '') => html.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim()

/** Is this a licence that lets NewsEdition reuse the photo? Pure, for the tests. */
export function isReusable(meta) {
  if (!meta) return false
  const short = String(meta.LicenseShortName ?? '').trim()
  if (String(meta.NonFree ?? '').toLowerCase() === 'true') return false
  if (/\bnc\b|\bnd\b|non-?commercial|no ?deriv|fair use|copyrighted/i.test(short)) return false
  return FREE_LICENCE_RE.test(short)
}

/** "Photo: <author>, <licence>, Wikimedia Commons" for the caption. */
export function creditLine(meta, lang = 'hi') {
  const artist = strip(meta?.Artist?.value ?? meta?.Artist ?? '').slice(0, 80) || 'Wikimedia Commons'
  const licence = String(meta?.LicenseShortName?.value ?? meta?.LicenseShortName ?? '').trim()
  return `${lang === 'hi' ? 'फ़ोटो' : 'Photo'}: ${artist}${licence ? ` (${licence})` : ''}, Wikimedia Commons`
}

async function getJson(url) {
  const res = await fetch(url, { headers: { 'User-Agent': UA, Accept: 'application/json' }, signal: AbortSignal.timeout(20_000) })
  if (!res.ok) throw new Error(`${new URL(url).host} ${res.status}`)
  return res.json()
}

const claimIds = (entity, prop) => (entity?.claims?.[prop] ?? []).map((c) => c?.mainsnak?.datavalue?.value).filter(Boolean)

/**
 * Finds the Wikidata person for a name (English name preferred; the Hindi name is a fallback) and returns their P18 photo, if its
 * licence allows reuse. `qid` skips the search when the caller already knows the person.
 * Returns { url, file, credit, licence, qid } or null.
 */
export async function findPhoto({ name, nameEn, qid, lang = 'hi', width = 1200 }) {
  try {
    // Search the English and the Hindi name both: the model's English spelling can differ from Wikidata's (Bhupendra / Bhupender).
    let ids = qid ? [qid] : []
    if (!qid) {
      for (const [q, l] of [[nameEn, 'en'], [name, 'hi']]) {
        if (!q) continue
        const s = await getJson(`https://www.wikidata.org/w/api.php?action=wbsearchentities&format=json&type=item&limit=6&language=${l}&uselang=${l}&search=${encodeURIComponent(q)}`)
        for (const r of s.search ?? []) if (!ids.includes(r.id)) ids.push(r.id)
      }
      ids = ids.slice(0, 12)
    }
    if (!ids.length) return null
    const e = await getJson(`https://www.wikidata.org/w/api.php?action=wbgetentities&format=json&props=claims|descriptions|labels|aliases&languages=en|hi&ids=${ids.join('|')}`)
    // A person (instance of human, Q5) whose description says they are a public figure, in search order.
    const person = ids.map((id) => e.entities?.[id]).find((ent) => {
      if (!ent) return false
      const human = claimIds(ent, 'P31').some((v) => v.id === 'Q5')
      const desc = `${ent.descriptions?.en?.value ?? ''} ${ent.descriptions?.hi?.value ?? ''}`
      // The item's own name must be the one asked for, so a namesake's photo is never used.
      const labels = [ent.labels?.en?.value, ent.labels?.hi?.value, ...(ent.aliases?.en ?? []).map((a) => a.value), ...(ent.aliases?.hi ?? []).map((a) => a.value)].filter(Boolean).map((l) => l.toLowerCase().replace(/\s+/g, ' ').trim())
      const asked = [nameEn, name].filter(Boolean).map((l) => l.toLowerCase().replace(/\s+/g, ' ').trim())
      const sameName = qid || labels.some((l) => asked.includes(l))
      return human && sameName && (qid || PUBLIC_ROLE_RE.test(desc))
    })
    if (!person) return null
    const files = claimIds(person, 'P18')
    for (const file of files) {
      const c = await getJson(`https://commons.wikimedia.org/w/api.php?action=query&format=json&prop=imageinfo&iiprop=url|extmetadata|mime|size&iiurlwidth=${width}&titles=${encodeURIComponent(`File:${file}`)}`)
      const page = Object.values(c.query?.pages ?? {})[0]
      const info = page?.imageinfo?.[0]
      if (!info || !/^image\/(jpeg|png|webp)$/.test(info.mime ?? '')) continue
      // A group or meeting photo would put someone else in the frame; a tiny one looks blurred on a 1080 px card.
      if (GROUP_FILE_RE.test(file)) { log(`photo of ${person.id} not used: looks like a group photo (${file})`); continue }
      if ((info.width ?? 0) < 400) { log(`photo of ${person.id} not used: only ${info.width} px wide`); continue }
      const meta = Object.fromEntries(Object.entries(info.extmetadata ?? {}).map(([k, v]) => [k, v?.value]))
      if (!isReusable(meta)) {
        log(`photo of ${person.id} not used: licence "${meta.LicenseShortName ?? '?'}"`)
        continue
      }
      return { url: info.thumburl || info.url, file, qid: person.id, licence: String(meta.LicenseShortName), credit: creditLine(meta, lang), page: info.descriptionurl }
    }
    log(`no reusable photo for ${person.id} (${name})`)
    return null
  } catch (err) {
    log(`photo search failed for ${name}: ${err instanceof Error ? err.message : err}`)
    return null
  }
}

/** Downloads the photo to `dest`; returns true on success. */
export async function downloadPhoto(url, dest, writeFileSync) {
  const res = await fetch(url, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(30_000) })
  if (!res.ok) return false
  writeFileSync(dest, Buffer.from(await res.arrayBuffer()))
  return true
}
