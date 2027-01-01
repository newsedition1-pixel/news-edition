/**
 * Licensed stock video clips for the news parts, from Pixabay (PIXABAY_API_KEY; Pixabay Content License: free, no
 * attribution required) or Pexels (PEXELS_API_KEY; Pexels licence). Pixabay is used when both keys are set, since
 * Pexels paused new API keys in December 2026. We credit the clips in every description anyway.
 * Each news part gets one to three clips found from the script writer's English search terms, downloaded into public/
 * so the renderer reads them locally. Without either key nothing changes.
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const PIXABAY = process.env.PIXABAY_API_KEY
const PEXELS = process.env.PEXELS_API_KEY
const log = (...a) => console.log('[newsroom]', ...a)

export const pexelsConfigured = () => !!(PIXABAY || PEXELS)
export const clipSource = () => (PIXABAY ? 'Pixabay' : PEXELS ? 'Pexels' : '')

/** One search, as a list of { id, duration, user, files: [{ link, width, height }] } from whichever source has a key. */
async function search(query, orientation) {
  if (PIXABAY) {
    // Pixabay asks that the same request is not repeated within 24 hours; each part searches its own terms once.
    const q = new URLSearchParams({ key: PIXABAY, q: query.slice(0, 100), video_type: 'film', safesearch: 'true', per_page: '20', min_width: '1280' })
    const res = await fetch(`https://pixabay.com/api/videos/?${q}`, { signal: AbortSignal.timeout(20_000) })
    if (!res.ok) throw new Error(`Pixabay search ${res.status}: ${(await res.text()).slice(0, 200)}`)
    return ((await res.json()).hits ?? []).map((h) => ({
      id: `pb-${h.id}`,
      duration: h.duration,
      user: h.user,
      about: `${h.tags ?? ''} ${h.pageURL ?? ''}`,
      // Portrait clips suit the Shorts but not the wide video, so they are left out of a landscape search.
      files: ['medium', 'small', 'large'].map((k) => h.videos?.[k]).filter((f) => f?.url && f.width && (orientation !== 'landscape' || f.width >= f.height)).map((f) => ({ link: f.url, width: f.width, height: f.height })),
    }))
  }
  const q = new URLSearchParams({ query, orientation, size: 'medium', per_page: '15' })
  const res = await fetch(`https://api.pexels.com/videos/search?${q}`, { headers: { Authorization: PEXELS }, signal: AbortSignal.timeout(20_000) })
  if (!res.ok) throw new Error(`Pexels search ${res.status}: ${(await res.text()).slice(0, 200)}`)
  return ((await res.json()).videos ?? []).map((v) => ({
    id: `px-${v.id}`,
    duration: v.duration,
    user: v.user?.name,
    about: v.url ?? '',
    files: (v.video_files ?? []).filter((f) => f.file_type === 'video/mp4').map((f) => ({ link: f.link, width: f.width, height: f.height })),
  }))
}

/** The best MP4 for a 1080p render: the smallest file at least 1280 wide (landscape) or 720 wide (portrait). */
function bestFile(v, orientation) {
  const files = v.files.filter((f) => /^https:/.test(f.link ?? '') && f.width && f.height)
  const minW = orientation === 'portrait' ? 720 : 1280
  const ok = files.filter((f) => f.width >= minW && f.width <= 2560).sort((a, b) => a.width - b.width)
  return ok[0] ?? files.sort((a, b) => b.width - a.width)[0]
}

/**
 * Finds and downloads up to `count` clips for the terms, skipping videos already used in this video.
 * `must`: a pattern the clip's own title or tags have to match (the 3D package: only clips that really show the thing).
 * Returns [{ src (path under public/), duration (s), credit, term }].
 */
export async function findClips(terms, { used, count = 2, minSeconds = 5, orientation = 'landscape', dir = 'public/broll', must = null } = {}) {
  if (!pexelsConfigured()) return []
  const source = clipSource()
  mkdirSync(dir, { recursive: true })
  const out = []
  for (const term of terms) {
    if (out.length >= count) break
    let videos = []
    try { videos = await search(term, orientation) } catch (e) { log(`${source} "${term}": ${e.message}`); continue }
    for (const v of videos) {
      if (out.length >= count) break
      if (used.has(v.id) || (v.duration ?? 0) < minSeconds || (must && !must.test(v.about ?? ''))) continue
      const f = bestFile(v, orientation)
      if (!f) continue
      try {
        const res = await fetch(f.link, { signal: AbortSignal.timeout(60_000) })
        if (!res.ok) continue
        const file = join(dir, `${v.id}.mp4`)
        writeFileSync(file, Buffer.from(await res.arrayBuffer()))
        used.add(v.id)
        out.push({ src: file.replace(/^public\//, ''), duration: v.duration, credit: v.user ? `${v.user} (${source})` : source, term })
        break // one clip per term, so the part shows different shots
      } catch { /* try the next video */ }
    }
  }
  return out
}

const STOP = new Set(['the', 'a', 'an', 'of', 'in', 'on', 'for', 'to', 'and', 'after', 'over', 'with', 'by', 'at', 'is', 'are', 'its', 'as', 'from', 'says', 'said'])

/** Search words from a story slug, for parts whose writer gave no terms. */
export const slugQuery = (slug = '') => slug.split('-').filter((w) => w.length > 2 && !STOP.has(w) && !/^\d+$/.test(w)).slice(0, 3).join(' ')

/**
 * Gives every voice-over part of the spec its clips:
 * about one clip per 12 seconds, at most 3, never the same Pexels video twice. Returns the credit names.
 */
export async function addClips(spec, fallback = '') {
  const credits = new Set()
  if (!pexelsConfigured()) {
    log('no PIXABAY_API_KEY or PEXELS_API_KEY: news parts show graphics, no video clips')
    return credits
  }
  const used = new Set()
  for (const s of spec.segments.filter((x) => x.role === 'vo')) {
    const want = Math.max(1, Math.min(3, Math.ceil(s.duration / 12)))
    const terms = [...(s.broll ?? []), fallback].filter(Boolean)
    const clips = await findClips(terms, { used, count: want })
    if (clips.length) {
      s.clips = clips.map(({ src, duration }) => ({ src, duration }))
      clips.forEach((c) => credits.add(c.credit))
    }
    log(`clips ${s.id}: ${clips.map((c) => `"${c.term}"`).join(', ') || 'none'}`)
  }
  return credits
}
