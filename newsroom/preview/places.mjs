// Preview branch only: which place photos and stock clips the 3D package would get. Posts nothing.
import { writeFileSync, mkdirSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { findPlace, downloadPhoto } from '../pipeline/quotephoto.mjs'
import { findClips } from '../pipeline/pexels.mjs'
import { CLIPS } from '../package/backgrounds.mjs'
mkdirSync('out/pv', { recursive: true })
const P = { rb: 'Rashtrapati Bhavan', pa: 'Palace of Assembly Chandigarh', hc: 'Punjab and Haryana High Court', sc: 'Supreme Court of India', parl: 'Parliament House New Delhi', mdu: 'Maharshi Dayanand University', ku: 'Kurukshetra University', aiims: 'All India Institute of Medical Sciences New Delhi', igi: 'Indira Gandhi International Airport', ggn: 'Gurgaon', pan: 'Panipat', eci: 'Election Commission of India', hisar: 'Hisar Airport', kmp: 'Western Peripheral Expressway', hau: 'Chaudhary Charan Singh Haryana Agricultural University' }
const meta = {}
const places = async () => { for (const [k, q] of Object.entries(P)) {
  const f = await findPlace({ nameEn: q })
  if (f) { await downloadPhoto(f.url, `out/pv/${k}.jpg`, writeFileSync); meta[k] = f }
  console.log(k, q, '->', f?.file ?? 'NONE', f?.licence ?? '')
  await new Promise((r) => setTimeout(r, 1200))
} }
const clips = async () => { for (const [w, [q, must]] of Object.entries(CLIPS)) {
  const used = new Set()
  for (const o of ['portrait', 'portrait', 'landscape', 'landscape', 'landscape', 'landscape']) {
    const [c] = await findClips([q], { used, count: 1, minSeconds: 6, orientation: o, dir: 'clips', must })
    if (!c) continue
    const id = c.src.split('/').pop().replace('.mp4', '')
    spawnSync('ffmpeg', ['-y', '-loglevel', 'error', '-ss', '3', '-i', c.src, '-frames:v', '1', '-vf', 'scale=480:-2', `out/pv/clip-${w}-${id}.jpg`])
    if (w === 'flag') spawnSync('cp', [c.src, `out/pv/${id}.mp4`])
    console.log('clip', w, id, c.duration, c.credit)
  }
} }
await Promise.all([places(), clips()])
writeFileSync('out/pv/meta.json', JSON.stringify(meta, null, 1))
