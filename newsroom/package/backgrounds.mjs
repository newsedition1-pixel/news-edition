/**
 * Pictures behind the scenes of the vertical 3D package (1 Jan 2027: the owner wants every video professional, and the flat map
 * behind every scene was not): reuse-allowed Commons photos of the story's own places, and a few neutral licensed stock clips.
 */
import { spawnSync } from 'node:child_process'
import { mkdirSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { downloadPhoto, findPlace } from '../pipeline/quotephoto.mjs'

/**
 * The writer's clip words (PACKAGE_CLIPS in src/lib/newsroom/package.ts) and the Pixabay video of each, every one looked at on
 * 1 Jan 2027. No search at run time: a search for "Indian flag" also gave a street march, one for "wheat field" a tornado.
 */
export const CLIPS = { flag: 175719, wheat: 17285, harvest: 232561, tractor: 180909, rain: 151744, station: 139303, powerline: 205625, solar: 259949 }

/** One Pixabay video by its number (Pixabay Content License: free, no credit needed; credited in the description all the same). */
async function pixabayClip(id, file) {
  const res = await fetch(`https://pixabay.com/api/videos/?${new URLSearchParams({ key: process.env.PIXABAY_API_KEY, id: String(id) })}`, { signal: AbortSignal.timeout(20_000) })
  if (!res.ok) throw new Error(`Pixabay ${res.status}`)
  const hit = (await res.json()).hits?.[0]
  const from = ['large', 'medium', 'small'].map((k) => hit?.videos?.[k]).filter((v) => v?.url && v.height >= 540 && v.width <= 2560)[0]
  if (!from) throw new Error('no usable file')
  const video = await fetch(from.url, { signal: AbortSignal.timeout(90_000) })
  if (!video.ok) throw new Error(`download ${video.status}`)
  writeFileSync(file, Buffer.from(await video.arrayBuffer()))
  return `${hit.user} (Pixabay)`
}

/**
 * Photos of the package's places (b1..b4) and its clips (c_<word>) as renderer pictures: { key: { file, name, frames?, count? } }.
 * `noFace(file)` refuses a photo with a person large in it. Whatever is not found is left out.
 */
export async function findBackgrounds(pkg, dir, { log, noFace, seconds = 11 }) {
  const photos = {}
  const credits = []
  mkdirSync(dir, { recursive: true })
  const seen = []
  for (const p of pkg.places ?? []) {
    for (let attempt = 0; attempt < 4 && !photos[p.key]; attempt++) {
      const found = await findPlace({ nameEn: p.nameEn, skip: seen })
      if (!found) break
      seen.push(found.file)
      const file = join(dir, `${p.key}-${attempt}.jpg`)
      if (!(await downloadPhoto(found.url, file, writeFileSync)) || !noFace(file)) {
        log(`${p.key}: ${found.file} not used`)
        continue
      }
      photos[p.key] = { file, name: p.name, ...(found.focus !== undefined ? { focus: found.focus } : {}) }
      credits.push(found.credit)
      log(`${p.key}: ${p.name}, photo ${found.file} (${found.licence})`)
    }
  }
  const words = [...new Set((pkg.scenes ?? []).map((s) => s.clip).filter((c) => c && CLIPS[c]))].slice(0, 2)
  if (words.length && !process.env.PIXABAY_API_KEY) log('no PIXABAY_API_KEY: no clips')
  for (const word of process.env.PIXABAY_API_KEY ? words : []) {
    try {
      const mp4 = join(dir, `${word}.mp4`)
      const user = await pixabayClip(CLIPS[word], mp4)
      // The renderer reads still frames: cut to fill 9:16, 25 a second.
      const out = join(dir, `c_${word}`)
      mkdirSync(out, { recursive: true })
      const r = spawnSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', mp4, '-t', String(seconds), '-vf', 'scale=810:1440:force_original_aspect_ratio=increase,crop=810:1440,fps=25', '-q:v', '3', join(out, '%04d.jpg')], { stdio: 'inherit' })
      const count = r.status === 0 ? readdirSync(out).length : 0
      if (count < 50) throw new Error(`only ${count} frames`)
      photos[`c_${word}`] = { file: join(out, '0001.jpg'), frames: out, count, name: '' }
      credits.push(`वीडियो: ${user}`)
      log(`clip ${word}: ${user}, ${count} frames`)
    } catch (e) {
      log(`clip ${word} left out: ${String(e.message ?? e).slice(0, 120)}`)
    }
  }
  return { photos, credits }
}
