/** Turns a checked package script and its voiced scenes into the renderer's spec (pkg_render.py). Pure. */

/** Words with start and end seconds, from ElevenLabs' character timings. */
export function wordsFrom(al) {
  const out = []
  if (!al?.characters) return out
  let cur = null
  al.characters.forEach((ch, i) => {
    if (/\s/.test(ch)) {
      if (cur) out.push(cur)
      cur = null
      return
    }
    if (!cur) cur = [ch, al.character_start_times_seconds[i], al.character_end_times_seconds[i]]
    else {
      cur[0] += ch
      cur[2] = al.character_end_times_seconds[i]
    }
  })
  if (cur) out.push(cur)
  return out.map(([w, a, b]) => [w, Number(a.toFixed(3)), Number(b.toFixed(3))])
}

/**
 * What moves behind each scene: the clip or place its writer chose, when it was found; otherwise the found picture used least, never
 * the one before. A scene keeps the drawn background when nothing was found.
 */
export function backgrounds(scenes, photos) {
  const all = Object.keys(photos ?? {}).filter((k) => /^(b\d$|c_)/.test(k))
  const used = Object.fromEntries(all.map((k) => [k, 0]))
  let prev = ''
  return scenes.map((s) => {
    const own = [s.clip ? `c_${s.clip}` : '', s.bg ?? ''].find((k) => k && all.includes(k) && k !== prev)
    // Only places stand in for a missing choice: a clip belongs to the scene it was chosen for.
    const spare = all.filter((k) => k !== prev && k.startsWith('b')).sort((a, b) => used[a] - used[b])[0]
    const pick = own ?? spare ?? (all.includes(s.bg) ? s.bg : '') ?? ''
    if (pick) used[pick]++
    prev = pick
    return pick
  })
}

const offset = (type) => (type === 'hook' ? 0.12 : 0.2)
const MIN = { hook: 6.5, teaser: 6.0, poll: 6.5 }

export function buildSpec(pkg, voiced, photos, now) {
  const name = Object.fromEntries((pkg.people ?? []).map((p) => [p.key, p]))
  // A person's own photo first; where there is none, the government photo of the event (photos.g1) fills the hook and teaser.
  const photo = (k, gov = false) => (k && photos[k] ? k : gov && photos.g1 ? 'g1' : undefined)
  const bgs = backgrounds(pkg.scenes, photos)
  const scenes = pkg.scenes.map((s, i) => {
    const { len, words } = voiced[i]
    const dur = Math.max(MIN[s.type] ?? 4.0, len + offset(s.type) + 0.3)
    const base = { type: s.type, dur: Number(dur.toFixed(2)), words, ...(s.strap ? { strap: s.strap } : {}), ...(bgs[i] ? { bg: bgs[i] } : {}) }
    const at = (frac) => Number((len * frac).toFixed(2))
    switch (s.type) {
      case 'hook':
        return {
          ...base,
          ...(s.from && s.to ? { seq: [[s.from, s.from_label || 'पहले'], [s.to, s.to_label || 'अब']], split: Number(Math.min(2.8, len * 0.45).toFixed(2)) } : { number: s.number, label: s.label || '' }),
          lines: s.lines ?? [],
          photo: photo(s.photo, true),
          stay: false,
        }
      case 'teaser': {
        const w = words.findIndex((x) => /आखिर|आख़िर|अंत/.test(x[0]))
        return { ...base, photo: photo(s.photo, true), title: s.title || '', teaser: s.teaser || '', teaser_at: w >= 0 ? words[w][1] : at(0.5) }
      }
      case 'points':
        return { ...base, title: s.title || '', points: s.points ?? [], times: (s.points ?? []).map((_, k, a) => at(k / a.length)) }
      case 'number':
        return { ...base, kicker: s.kicker || '', value: s.value || '', label: s.label || '', lines: s.lines ?? [], line_times: [1.2, at(0.6)] }
      case 'quote': {
        const p = name[s.photo] ?? {}
        return { ...base, photo: photo(s.photo), name: p.name || '', title: p.role || '', quote: s.quote || '', ...(s.more ? { more: s.more } : {}), kicker: s.kicker || (s.exact ? 'बयान' : 'दावा'), exact: !!s.exact }
      }
      case 'person': {
        const p = name[s.photo] ?? {}
        return { ...base, photo: photo(s.photo), name: p.name || '', title: p.role || '', lines: s.lines ?? [] }
      }
      case 'change': {
        const who = (k) => ({ name: name[k]?.name || '', role: name[k]?.role || '' })
        return { ...base, title: s.title || '', from: photo(s.out), to: photo(s.in), from_label: s.out_label || '', to_label: s.in_label || '', from_info: who(s.out), to_info: who(s.in) }
      }
      default: {
        const { vo: _v, say: _s, bg: _b, clip: _c, ...rest } = s
        return { ...rest, ...base }
      }
    }
  })
  scenes.push({ type: 'end', dur: 1.3 })
  const d = new Date(now.getTime() + 330 * 60_000)
  const months = ['जनवरी', 'फ़रवरी', 'मार्च', 'अप्रैल', 'मई', 'जून', 'जुलाई', 'अगस्त', 'सितंबर', 'अक्टूबर', 'नवंबर', 'दिसंबर']
  return {
    lang: 'hi',
    date: `${d.getUTCDate()} ${months[d.getUTCMonth()]} ${d.getUTCFullYear()}`,
    tag: pkg.tag || 'बड़ी ख़बर',
    region: pkg.region || '',
    captions: true,
    // Places of the map scene, also pinned on the state map that stands in for a missing photo.
    pins: (pkg.scenes.find((s) => s.type === 'map')?.places ?? []).slice(0, 4),
    ticker: pkg.ticker?.length ? pkg.ticker : [pkg.title],
    photos,
    scenes,
  }
}

