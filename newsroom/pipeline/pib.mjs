#!/usr/bin/env node
/**
 * Photos from the Press Information Bureau (PIB) for government stories.
 *
 * PIB's copyright policy lets anyone reproduce its material free of charge, if it is reproduced accurately, not
 * used in a misleading way and the source is acknowledged; material that belongs to someone else is excluded.
 * So a photo is used only when a PIB release of the last few days clearly matches the story (most of its title
 * words are the same), only photos from PIB's own photo folder are taken (no logos, campaign banners or emblems),
 * and every video carries "Photo: PIB" on screen and in the description.
 *
 *   node pipeline/pib.mjs probe     prints what today's feeds hold and a still of the first photos (no video made)
 */
import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'

const log = (...a) => console.log('[newsroom]', ...a)
const UA = { 'User-Agent': 'NewsEditionBot/1.0 (https://newsedition.in; newsroom video picture)' }
// Press release feeds of PIB Delhi (Regid=3): Lang=1 English, Lang=2 Hindi.
const FEED = (lang) => `https://pib.gov.in/RssMain.aspx?ModId=6&Lang=${lang === 'hi' ? 2 : 1}&Regid=3`

/** Campaign banners, logos and emblems that releases carry next to their photos: never shown. */
const NOT_A_PHOTO = /logo|emblem|banner|amrit|azadi|akam|g20|swachh|maati|tiranga|harghar|har-ghar|yoga-?day|mygov|header|footer|icon|qr/i
const STOP = new Set([
  'the', 'and', 'for', 'with', 'from', 'that', 'this', 'into', 'over', 'under', 'after', 'will', 'has', 'have', 'its', 'are', 'was', 'were', 'his', 'her', 'their', 'shri', 'smt', 'minister', 'ministry', 'india', 'indian', 'government', 'union', 'today', 'new', 'delhi', 'says', 'said',
  'के', 'की', 'का', 'को', 'में', 'से', 'पर', 'और', 'ने', 'है', 'हैं', 'एक', 'लिए', 'तथा', 'यह', 'इस', 'भी', 'श्री', 'मंत्री', 'मंत्रालय', 'केंद्रीय', 'भारत', 'सरकार', 'आज', 'नई', 'दिल्ली', 'किया', 'कहा', 'दी', 'दिया', 'गया',
])

/** Significant words of a title, in any script. */
export function words(text = '') {
  return [...new Set(String(text).toLowerCase().normalize('NFC').match(/[\p{L}\p{M}\p{N}]+/gu) ?? [])]
    .filter((w) => w.length > 2 && !STOP.has(w) && !/^\d+$/.test(w))
}

/** How well a release title matches the story title: shared words, and their share of the shorter title. */
export function match(a, b) {
  const x = words(a)
  const y = new Set(words(b))
  const shared = x.filter((w) => y.has(w)).length
  return { shared, ratio: shared / Math.max(1, Math.min(x.length, y.size)) }
}

/** A release that clearly tells the same story: at least 3 shared words and half of the shorter title. */
export const sameStory = (m) => m.shared >= 3 && m.ratio >= 0.5

const decode = (s) => s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').trim()

async function get(url, ms = 15_000) {
  const res = await fetch(url, { headers: UA, signal: AbortSignal.timeout(ms) })
  if (!res.ok) throw new Error(`${res.status}`)
  return res
}

/** The latest releases of the feed: [{ title, link, prid }]. */
export async function releases(lang) {
  const xml = await (await get(FEED(lang))).text()
  return [...xml.matchAll(/<item>([\s\S]*?)<\/item>/g)].map(([, it]) => {
    const title = decode(it.match(/<title>([\s\S]*?)<\/title>/)?.[1] ?? '')
    const link = decode(it.match(/<link>([\s\S]*?)<\/link>/)?.[1] ?? '')
    return { title, link, prid: link.match(/PRID=(\d+)/i)?.[1] }
  }).filter((r) => r.title && r.prid)
}

/** Photo addresses in a release page: only PIB's own photo folder, no banners or logos. */
export async function releasePhotoUrls(prid) {
  const html = await (await get(`https://pib.gov.in/PressReleaseIframePage.aspx?PRID=${prid}`)).text()
  const urls = [...html.matchAll(/<img[^>]+src\s*=\s*["']([^"']+)["']/gi)].map(([, s]) => s.trim())
    .map((s) => (s.startsWith('//') ? `https:${s}` : s.startsWith('/') ? `https://static.pib.gov.in${s}` : s))
    .filter((s) => /^https:\/\/static\.pib\.gov\.in\/WriteReadData\/specificdocs\/photo\//i.test(s) && /\.(jpe?g|png)(\?|$)/i.test(s))
    .filter((s) => !NOT_A_PHOTO.test(decodeURIComponent(s.split('/').pop() ?? '')))
  return [...new Set(urls)]
}

function size(file) {
  try {
    const [w, h] = execFileSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height', '-of', 'csv=p=0', file]).toString().trim().split(',').map(Number)
    return { w, h }
  } catch { return { w: 0, h: 0 } }
}

/** Downloads up to `count` real photos (wide, at least 640 px) of the release into public/pib/. */
export async function downloadPhotos(prid, { count = 2, dir = 'public/pib' } = {}) {
  mkdirSync(dir, { recursive: true })
  const out = []
  for (const [i, url] of (await releasePhotoUrls(prid)).entries()) {
    if (out.length >= count) break
    try {
      const file = `${dir}/${prid}-${i}.${/\.png/i.test(url) ? 'png' : 'jpg'}`
      writeFileSync(file, Buffer.from(await (await get(url, 30_000)).arrayBuffer()))
      const { w, h } = size(file)
      // Posters and infographics are tall or square; photos of the event are wide.
      if (w >= 640 && w / h >= 1.15 && w / h <= 2.4) out.push({ src: file.replace(/^public\//, ''), w, h, url })
    } catch { /* skip this photo */ }
  }
  return out
}

/**
 * Photos of the PIB release that tells the same story (any of `titles`), or [] when no release clearly matches.
 * Returns [{ src (path under public/), url, release }].
 */
export async function pibPhotos(titles, lang, { count = 2 } = {}) {
  try {
    const list = await releases(lang)
    const best = list.flatMap((r) => [titles].flat().filter(Boolean).map((t) => ({ ...r, m: match(t, r.title) }))).filter((r) => sameStory(r.m)).sort((a, b) => b.m.shared - a.m.shared || b.m.ratio - a.m.ratio)[0]
    if (!best) {
      log(`PIB: no release matches (${list.length} in the feed)`)
      return []
    }
    const photos = await downloadPhotos(best.prid, { count })
    log(`PIB: release ${best.prid} matches (${best.m.shared} words): ${photos.length} photo(s)`)
    return photos.map((p) => ({ ...p, release: `https://pib.gov.in/PressReleasePage.aspx?PRID=${best.prid}` }))
  } catch (e) {
    log(`PIB: feed not reachable (${e.message})`)
    return []
  }
}

/**
 * Puts the photos at the start of the first news parts (before their stock clips), labelled "Photo: PIB",
 * and returns the credit line for the descriptions, or '' when there is none.
 */
export function addPibPhotos(spec, photos) {
  if (!photos.length) return ''
  const parts = spec.segments.filter((s) => s.role === 'vo')
  photos.forEach((p, i) => {
    const s = parts[i]
    if (!s) return
    s.clips = [{ src: p.src, duration: 6, image: true, label: 'Photo: PIB' }, ...(s.clips ?? [])]
  })
  return `Photo: Press Information Bureau (PIB), Government of India (${photos[0].release}).`
}

/** Prints a JPEG still of a picture into the log as base64 lines, for review. */
function printImage(file, name) {
  try {
    mkdirSync('out/stills', { recursive: true })
    const jpg = `out/stills/${name}.jpg`
    execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', file, '-vf', 'scale=-2:360', '-q:v', '6', jpg])
    const parts = readFileSync(jpg).toString('base64').match(/.{1,6000}/g) ?? []
    parts.forEach((p, i) => console.log(`[still ${name} ${i + 1}/${parts.length}] ${p}`))
  } catch (e) {
    log(`still ${name} failed: ${e.message}`)
  }
}

// Probe: what the feeds hold today, which releases have usable photos, and a still of the first two.
if (process.argv[2] === 'probe') {
  let shown = 0
  for (const lang of ['en', 'hi']) {
    let list = []
    try { list = await releases(lang) } catch (e) { log(`PIB ${lang} feed: ${e.message}`); continue }
    log(`PIB ${lang} feed: ${list.length} releases`)
    for (const r of list.slice(0, 12)) {
      let urls = []
      try { urls = await releasePhotoUrls(r.prid) } catch (e) { log(`  ${r.prid}: page ${e.message}`); continue }
      log(`  ${r.prid}: ${urls.length} photo(s) — ${r.title.slice(0, 90)}`)
      if (urls.length && shown < 2) {
        for (const p of await downloadPhotos(r.prid, { count: 1, dir: 'out/pib' })) {
          log(`    kept ${p.w}x${p.h}`)
          printImage(`out/pib/${p.src.split('/').pop()}`, `pib-${r.prid}`)
          shown++
        }
      }
    }
  }
}
