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
const PUBLIC_ROLE_RE = /politician|minister|chief minister|member of|leader|president|prime minister|governor|party|spokesperson|official|judge|diplomat|ambassador|businessperson|executive|cricketer|athlete|actor|actress|activist|economist|civil servant|journalist|sarsanghchalak|rashtriya swayamsevak|lok sabha|rajya sabha|legislat|राजनेता|मंत्री|नेता|सांसद|विधायक|सरसंघचालक|अध्यक्ष/i
/** Wikidata facts that also mark a public figure: a position held (P39), a party (P102), or the occupation politician (Q82955). */
const isPublicFigure = (ent) => (ent?.claims?.P39?.length ?? 0) > 0 || (ent?.claims?.P102?.length ?? 0) > 0 || claimIds(ent, 'P106').some((v) => v.id === 'Q82955')

/** Levenshtein distance, for spellings of one name (Bhupendra / Bhupender). */
function distance(a, b) {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)])
  for (let j = 1; j <= b.length; j++) d[0][j] = j
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
  return d[a.length][b.length]
}
/** Hindi spellings of one name: न्द / ंद, chandrabindu, nukta and halant do not count. */
const hiKey = (s) => s.normalize('NFC').replace(/न्(?=[क-ह])/g, 'ं').replace(/[ंँ़्\s]/g, '')
const enKey = (s) => s.toLowerCase().replace(/[^a-z ]/g, '').replace(/\s+/g, ' ').trim()

/** A post or honorific in front of a name ("प्रधानमंत्री नरेंद्र मोदी", "PM Narendra Modi") is not part of the name. */
const TITLE_RE = /^(?:(?:पूर्व|केंद्रीय|प्रदेश|राज्य|उप|डिप्टी|former|union|deputy|state)\s+)*(?:प्रधानमंत्री|मुख्यमंत्री|उपमुख्यमंत्री|मंत्री|राष्ट्रपति|राज्यपाल|सांसद|विधायक|सीएम|पीएम|श्री|श्रीमती|सुश्री|डॉ\.?|डॉक्टर|माननीय|prime minister|chief minister|deputy chief minister|minister|president|governor|mp|mla|cm|pm|shri|sri|smt\.?|mr\.?|mrs\.?|ms\.?|dr\.?)\s+/i
export function bareName(name = '') {
  let out = String(name).trim()
  for (let i = 0; i < 3; i++) {
    const next = out.replace(TITLE_RE, '').trim()
    if (next === out) break
    out = next
  }
  return out || String(name).trim()
}

/** Every word of the asked name (two words or more) is a word of the label, in order: इकरा हसन / इक़रा हसन चौधरी, Iqra Hasan / Iqra Hasan Choudhary. */
function wordsIn(labelWords, askedWords, same) {
  if (askedWords.length < 2) return false
  let at = 0
  for (const w of labelWords) if (at < askedWords.length && same(w, askedWords[at])) at++
  return at === askedWords.length
}

/** Is a Wikidata label or alias the same person's name as the one asked for? Same surname, at most 2 letters apart, or all its words. */
export function sameNameAs(label, { name, nameEn }) {
  if (/[\u0900-\u097F]/.test(label)) {
    if (!name) return false
    if (hiKey(label) === hiKey(name)) return true
    const w = (s) => s.normalize('NFC').split(/\s+/).map(hiKey).filter(Boolean)
    return wordsIn(w(label), w(name), (x, y) => x === y)
  }
  if (!nameEn) return false
  const a = enKey(label)
  const b = enKey(nameEn)
  if (!a || !b) return false
  if (a.split(' ').at(-1) === b.split(' ').at(-1) && distance(a, b) <= 2) return true
  // Iqra / Ikra: one letter apart per word, first letter the same.
  return wordsIn(a.split(' '), b.split(' '), (x, y) => x === y || (x[0] === y[0] && x.length > 2 && distance(x, y) <= 1))
}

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

/** One API call; a busy search or a rate limit (both seen on 1 Jan 2027) is asked again after a pause. */
async function getJson(url) {
  for (let attempt = 1; ; attempt++) {
    const res = await fetch(url, { headers: { 'User-Agent': UA, Accept: 'application/json' }, signal: AbortSignal.timeout(20_000) })
    const body = res.ok ? await res.json() : null
    const busy = res.status === 429 || res.status === 503 || /too-busy|ratelimited|maxlag/.test(String(body?.error?.code ?? ''))
    if (body && !busy) return body
    if (!busy || attempt >= 4) throw new Error(`${new URL(url).host} ${res.ok ? body?.error?.code : res.status}`)
    await new Promise((done) => setTimeout(done, attempt * 4000))
  }
}

const claimIds = (entity, prop) => (entity?.claims?.[prop] ?? []).map((c) => c?.mainsnak?.datavalue?.value).filter(Boolean)

/**
 * Finds the Wikidata person for a name (English name preferred; the Hindi name is a fallback) and returns their P18 photo, if its
 * licence allows reuse. `qid` skips the search when the caller already knows the person.
 * Returns { url, file, credit, licence, qid } or null.
 */
/**
 * Is a photo too old to show someone as they look today? Commons gives the date as free text or HTML: the latest year in it counts,
 * and a photo without a year is kept.
 */
export function tooOld(date, maxAgeYears, now = new Date()) {
  const years = (strip(String(date ?? '')).match(/\b(?:19|20)\d\d\b/g) ?? []).map(Number)
  return maxAgeYears > 0 && years.length > 0 && now.getUTCFullYear() - Math.max(...years) > maxAgeYears
}

/** maxAgeYears: photos taken longer ago are left out (the 3D package, 1 Jan 2027: a leader's 2006 photo looked unprofessional). */
export async function findPhoto({ name: asked, nameEn: askedEn, qid, lang = 'hi', width = 1200, skip = [], maxAgeYears = 0 }) {
  const name = bareName(asked)
  const nameEn = askedEn ? bareName(askedEn) : askedEn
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
    if (!ids.length) {
      log(`no Wikidata result for ${name} / ${nameEn ?? '-'}`)
      return null
    }
    const e = await getJson(`https://www.wikidata.org/w/api.php?action=wbgetentities&format=json&props=claims|descriptions|labels|aliases&languages=en|hi&ids=${ids.join('|')}`)
    // A person (instance of human, Q5) whose description says they are a public figure, in search order.
    const person = ids.map((id) => e.entities?.[id]).find((ent) => {
      if (!ent) return false
      const human = claimIds(ent, 'P31').some((v) => v.id === 'Q5')
      const desc = `${ent.descriptions?.en?.value ?? ''} ${ent.descriptions?.hi?.value ?? ''}`
      // The item's own name must be the one asked for, so a namesake's photo is never used.
      const labels = [ent.labels?.en?.value, ent.labels?.hi?.value, ...(ent.aliases?.en ?? []).map((a) => a.value), ...(ent.aliases?.hi ?? []).map((a) => a.value)].filter(Boolean)
      const sameName = qid || labels.some((l) => sameNameAs(l, { name, nameEn }))
      return human && sameName && (qid || PUBLIC_ROLE_RE.test(desc) || isPublicFigure(ent))
    })
    if (!person) {
      log(`no Wikidata person found for ${name} / ${nameEn ?? '-'}`)
      return null
    }
    // The person's own photo (P18) first, then single-person photos in their own Commons category (P373), named after them.
    const files = claimIds(person, 'P18')
    const category = claimIds(person, 'P373')[0]
    if (category) {
      try {
        const cat = await getJson(`https://commons.wikimedia.org/w/api.php?action=query&format=json&list=categorymembers&cmtype=file&cmlimit=40&cmtitle=${encodeURIComponent(`Category:${category}`)}`)
        const surname = enKey(person.labels?.en?.value ?? nameEn ?? '').split(' ').at(-1)
        for (const m of cat.query?.categorymembers ?? []) {
          const file = String(m.title ?? '').replace(/^File:/, '')
          if (surname && surname.length > 2 && enKey(file).includes(surname) && !files.includes(file)) files.push(file)
        }
      } catch (err) {
        log(`Commons category of ${person.id} not read: ${err instanceof Error ? err.message : err}`)
      }
    }
    // Last, a Commons search for the person's full English name: only file names that carry every word of it.
    const label = enKey(person.labels?.en?.value ?? '')
    if (files.length < 3 && label.split(' ').length >= 2) {
      try {
        const found = await getJson(`https://commons.wikimedia.org/w/api.php?action=query&format=json&list=search&srnamespace=6&srlimit=20&srsearch=${encodeURIComponent(`"${person.labels.en.value}"`)}`)
        for (const r of found.query?.search ?? []) {
          const file = String(r.title ?? '').replace(/^File:/, '')
          const words = enKey(file).split(' ')
          if (label.split(' ').every((w) => words.includes(w)) && !files.includes(file)) files.push(file)
        }
      } catch (err) {
        log(`Commons search for ${person.id} failed: ${err instanceof Error ? err.message : err}`)
      }
    }
    let small = null
    for (const file of files.slice(0, 15)) {
      // A caller that could not use a file (the news package: no clear face in it) asks again without it.
      if (skip.includes(file)) continue
      const c = await getJson(`https://commons.wikimedia.org/w/api.php?action=query&format=json&prop=imageinfo&iiprop=url|extmetadata|mime|size&iiurlwidth=${width}&titles=${encodeURIComponent(`File:${file}`)}`)
      const page = Object.values(c.query?.pages ?? {})[0]
      const info = page?.imageinfo?.[0]
      if (!info || !/^image\/(jpeg|png|webp)$/.test(info.mime ?? '')) continue
      // A group or meeting photo would put someone else in the frame; a tiny one looks blurred on a 1080 px card.
      if (tooOld(info.extmetadata?.DateTimeOriginal?.value, maxAgeYears)) { log(`photo of ${person.id} not used: more than ${maxAgeYears} years old (${file})`); continue }
      if (GROUP_FILE_RE.test(file)) { log(`photo of ${person.id} not used: looks like a group photo (${file})`); continue }
      if ((info.width ?? 0) < 400) {
        // Kept aside: a small real photo is still used when no larger one is found (never under 240 px).
        if ((info.width ?? 0) >= 240 && !small) small = { file, info }
        else log(`photo of ${person.id} not used: only ${info.width} px wide`)
        continue
      }
      const meta = Object.fromEntries(Object.entries(info.extmetadata ?? {}).map(([k, v]) => [k, v?.value]))
      if (!isReusable(meta)) {
        log(`photo of ${person.id} not used: licence "${meta.LicenseShortName ?? '?'}"`)
        continue
      }
      return { url: info.thumburl || info.url, file, qid: person.id, licence: String(meta.LicenseShortName), credit: creditLine(meta, lang), page: info.descriptionurl }
    }
    if (small) {
      const meta = Object.fromEntries(Object.entries(small.info.extmetadata ?? {}).map(([k, v]) => [k, v?.value]))
      if (!GROUP_FILE_RE.test(small.file) && isReusable(meta)) {
        log(`photo of ${person.id}: only a small one (${small.info.width} px), used`)
        return { url: small.info.url, file: small.file, qid: person.id, licence: String(meta.LicenseShortName), credit: creditLine(meta, lang), page: small.info.descriptionurl }
      }
    }
    log(`no reusable photo for ${person.id} (${name})`)
    return null
  } catch (err) {
    log(`photo search failed for ${name}: ${err instanceof Error ? err.message : err}`)
    return null
  }
}

const PLACE_NOT_RE = /\b(logo|map|plan|stamp|seal|emblem|coat of arms|flag|coin|drawing|painting|sketch|poster|diagram|model|replica|interior|inside|hall|museum|gallery|exhibit\w*|artefact|garden|kitchen|guard|parade|plaque|sign ?board|protest|visit\w*|minister|president \w+|pm|cm|addressing|inaugurat\w*|rangoli|statue|bust|bird|flower|tree|car|stairs?|ceiling|door|window|detail|close ?up|18\d\d|19\d\d)\b/i
const PLACE_STOP = new Set(['the', 'of', 'in', 'at', 'and', 'building', 'india', 'new', 'state'])
const placeWords = (s) => String(s).toLowerCase().replace(/\.(jpe?g|png|webp)$/, '').replace(/[^a-z ]+/g, ' ').split(/\s+/).filter((w) => w.length > 2 && !PLACE_STOP.has(w))

/** May this Commons file stand for the place? Its name carries every word of the place's, and it is not a map, an exhibit or an event. */
export function isPlaceFile(file, nameEn) {
  const want = placeWords(nameEn)
  const have = new Set(placeWords(file))
  return want.length > 0 && want.every((w) => have.has(w)) && !PLACE_NOT_RE.test(file.replace(/[_-]+/g, ' ')) && !GROUP_FILE_RE.test(file.replace(/_/g, ' '))
}
/** How much else a file's name says: "Rashtrapati Bhavan.jpg" shows the building, a long name often a part of it or something in it. */
export const placeExtra = (file, nameEn) => placeWords(file).length - placeWords(nameEn).length

/**
 * Pictures somebody has looked at (1 Jan 2027), asked for by file name: no search, which was busy in two of three trials. focus: how
 * far down the picture what matters is (0 top, 1 bottom), for a wide crop. Their licences are still read at run time.
 */
const KNOWN_PLACES = {
  'rashtrapati bhavan': { file: 'Rashtrapati Bhavan-2.jpg', focus: 0.95 },
  'palace of assembly chandigarh': { file: 'Palace of Assembly Chandigarh.jpg', focus: 0.35 },
  'supreme court of india': { file: 'Supreme Court of India 01.jpg', focus: 0.5 },
  'constitution of india': { file: 'Constitution of India (31667825533).jpg', focus: 0.5 },
  'kurukshetra university': { file: 'Kurukshetra University1.jpg', focus: 0.5 },
  'indira gandhi international airport': { file: 'Delhi airport terminal 3 (cropped).jpg', focus: 0.4 },
}

/** Wikidata's picture of these shows something else than today's viewer knows (the old Parliament House, seen 1 Jan 2027). */
const PLACE_SKIP_RE = /\bparliament\b/i

/**
 * A reuse-allowed photo of a building or institution on Wikimedia Commons, wide and sharp enough to fill the screen, or null: the
 * picture Wikidata lists for it, then a Commons file named exactly after it. Towns and districts get none: their pictures show
 * whatever somebody photographed there (a trial on 1 Jan 2027 gave a pigeon for Gurgaon and a shrine for Panipat).
 * Returns { url, file, licence, credit } like findPhoto. Files in `skip` were already tried.
 */
export async function findPlace({ nameEn, lang = 'hi', width = 1920, skip = [], maxAgeYears = 15 }) {
  const usable = (p, named) => {
    const file = String(p?.title ?? '').replace(/^File:/, '')
    const info = p?.imageinfo?.[0]
    if (!info || skip.includes(file) || !/^image\/(jpeg|png|webp)$/.test(info.mime ?? '') || (!named && !isPlaceFile(file, nameEn))) return null
    const ratio = info.width / Math.max(1, info.height)
    if (info.width < 1200 || info.height < 800 || ratio < 1.15 || ratio > 2.6) return null
    if (!named && tooOld(info.extmetadata?.DateTimeOriginal?.value, maxAgeYears)) return null
    const meta = Object.fromEntries(Object.entries(info.extmetadata ?? {}).map(([k, v]) => [k, v?.value]))
    if (!isReusable(meta)) return null
    return { url: info.thumburl || info.url, file, licence: String(meta.LicenseShortName), credit: creditLine(meta, lang) }
  }
  if (PLACE_SKIP_RE.test(nameEn)) return null
  const IMAGE = `prop=imageinfo&iiprop=url|extmetadata|mime|size&iiurlwidth=${width}`
  const known = KNOWN_PLACES[String(nameEn).toLowerCase().replace(/^the /, '').trim()]
  if (known) {
    try {
      const c = await getJson(`https://commons.wikimedia.org/w/api.php?action=query&format=json&${IMAGE}&titles=${encodeURIComponent(`File:${known.file}`)}`)
      const found = usable(Object.values(c.query?.pages ?? {})[0], true)
      if (found) return { ...found, focus: known.focus }
    } catch (err) {
      log(`known picture of ${nameEn} not read: ${err instanceof Error ? err.message : err}`)
    }
  }
  try {
    const s = await getJson(`https://www.wikidata.org/w/api.php?action=wbsearchentities&format=json&type=item&limit=5&language=en&uselang=en&search=${encodeURIComponent(nameEn)}`)
    const ids = (s.search ?? []).map((r) => r.id)
    if (ids.length) {
      const e = await getJson(`https://www.wikidata.org/w/api.php?action=wbgetentities&format=json&props=claims|labels|aliases&languages=en&ids=${ids.join('|')}`)
      for (const id of ids) {
        const ent = e.entities?.[id]
        const key = (x) => placeWords(x).sort().join(' ')
        const same = [ent?.labels?.en?.value, ...(ent?.aliases?.en ?? []).map((a) => a.value)].filter(Boolean).some((l) => key(l) === key(nameEn))
        if (!same) continue
        // A town has a population; a building does not.
        if ((ent.claims?.P1082?.length ?? 0) > 0) return null
        const file = claimIds(ent, 'P18')[0]
        if (!file || claimIds(ent, 'P31').some((v) => v.id === 'Q5') || PLACE_NOT_RE.test(String(file).replace(/[_-]+/g, ' '))) continue
        const c = await getJson(`https://commons.wikimedia.org/w/api.php?action=query&format=json&${IMAGE}&titles=${encodeURIComponent(`File:${file}`)}`)
        const found = usable(Object.values(c.query?.pages ?? {})[0], true)
        if (found) return found
      }
    }
  } catch (err) {
    log(`Wikidata picture of ${nameEn} not read: ${err instanceof Error ? err.message : err}`)
  }
  // A Commons file named exactly after the place: from the search, and when the search is busy (two places of one package on 1 Jan
  // 2027, after four tries each) from the place's own category and from the list of files that begin with its name.
  if (placeWords(nameEn).length >= 2) {
    const name = String(nameEn).replace(/^the /i, '').trim()
    const lists = [
      ['search', `generator=search&gsrnamespace=6&gsrlimit=50&gsrsearch=${encodeURIComponent(`${nameEn} filetype:bitmap`)}`],
      ['category', `generator=categorymembers&gcmtype=file&gcmlimit=50&gcmtitle=${encodeURIComponent(`Category:${name}`)}`],
      ['file names', `generator=allimages&gailimit=50&gaiprefix=${encodeURIComponent(name.replace(/ /g, '_'))}`],
    ]
    for (const [kind, list] of lists) {
      try {
        const s = await getJson(`https://commons.wikimedia.org/w/api.php?action=query&format=json&${list}&${IMAGE}`)
        const pages = Object.values(s.query?.pages ?? {}).map((p) => ({ p, extra: placeExtra(String(p.title ?? '').replace(/^File:/, ''), nameEn) }))
        for (const { p, extra } of pages.sort((a, b) => a.extra - b.extra || (a.p.index ?? 0) - (b.p.index ?? 0))) {
          if (extra > 0) break
          const found = usable(p, false)
          if (found) return found
        }
        if (kind === 'search') break // it answered: the other two would only list the same files again
      } catch (err) {
        log(`place photo ${kind} failed for ${nameEn}: ${err instanceof Error ? err.message : err}`)
      }
    }
  }
  log(`no reusable photo of the place ${nameEn}`)
  return null
}

/** Downloads the photo to `dest`; returns true on success. */
export async function downloadPhoto(url, dest, writeFileSync) {
  const res = await fetch(url, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(30_000) }).catch((err) => {
    log(`photo download failed: ${err instanceof Error ? err.message : err}`)
    return null
  })
  if (!res?.ok) {
    if (res) log(`photo download failed: HTTP ${res.status}`)
    return false
  }
  writeFileSync(dest, Buffer.from(await res.arrayBuffer()))
  return true
}
