/**
 * Pictures behind the scenes of the vertical 3D package (1 Jan 2027: the owner wants every video professional, and the flat map
 * behind every scene was not): reuse-allowed Commons photos of the story's own places, and a few neutral licensed stock clips.
 */
import { spawnSync } from 'node:child_process'
import { mkdirSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { downloadPhoto, findPlace } from '../pipeline/quotephoto.mjs'
import { findClips, pexelsConfigured } from '../pipeline/pexels.mjs'

/** The writer's clip words (PACKAGE_CLIPS in src/lib/newsroom/package.ts): what to search, and what the clip's own title must say. */
export const CLIPS = {
  flag: ['Indian flag waving', /(india|tiranga|tricolou?r)[\w-]*.*flag|flag.*(india|tiranga|tricolou?r)/i],
  wheat: ['wheat field', /wheat/i],
  tractor: ['tractor field', /tractor/i],
  rain: ['heavy rain', /rain/i],
  highway: ['highway traffic aerial', /highway|expressway/i],
  train: ['Indian railway train', /(india|indian).*(train|rail)|(train|rail).*india/i],
  rupee: ['Indian rupee notes', /rupee/i],
  powerline: ['power lines electricity', /power-?\s?line|electric|pylon|transmission/i],
  river: ['river aerial', /river/i],
  construction: ['construction site crane', /construction/i],
  solar: ['solar panels', /solar/i],
  gavel: ['judge gavel', /gavel/i],
  stadium: ['cricket stadium', /stadium/i],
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
      photos[p.key] = { file, name: p.name }
      credits.push(found.credit)
      log(`${p.key}: ${p.name}, photo ${found.file} (${found.licence})`)
    }
  }
  const words = [...new Set((pkg.scenes ?? []).map((s) => s.clip).filter((c) => c && CLIPS[c]))].slice(0, 2)
  if (words.length && !pexelsConfigured()) log('no stock clip key: no clips')
  for (const word of pexelsConfigured() ? words : []) {
    const [query, must] = CLIPS[word]
    for (const orientation of ['portrait', 'landscape']) {
      const [clip] = await findClips([query], { used: new Set(), count: 1, minSeconds: 6, orientation, dir, must })
      if (!clip) continue
      // The renderer reads still frames: cut to fill 9:16, 25 a second.
      const out = join(dir, `c_${word}`)
      mkdirSync(out, { recursive: true })
      const r = spawnSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', clip.src, '-t', String(seconds), '-vf', 'scale=810:1440:force_original_aspect_ratio=increase,crop=810:1440,fps=25', '-q:v', '3', join(out, '%04d.jpg')], { stdio: 'inherit' })
      const count = r.status === 0 ? readdirSync(out).length : 0
      if (count < 50) continue
      photos[`c_${word}`] = { file: join(out, '0001.jpg'), frames: out, count, name: '' }
      credits.push(`वीडियो: ${clip.credit}`)
      log(`clip ${word}: ${clip.credit}, ${count} frames`)
      break
    }
    if (!photos[`c_${word}`]) log(`clip ${word}: none found`)
  }
  return { photos, credits }
}
