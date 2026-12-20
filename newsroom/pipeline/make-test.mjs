#!/usr/bin/env node
/**
 * NewsEdition newsroom: test run. Makes ONE video (16:9) and its vertical Short from a spec, and posts NOTHING.
 *
 *   node pipeline/make-test.mjs specs/test-hi-canada-cepa.json
 *
 * Steps: voice for every segment (ElevenLabs, with word timings) -> real segment lengths ->
 * anchor clips for anchor segments (HeyGen talking photo with that voice) -> spec with media paths -> render.
 * Keys come from the environment (GitHub secrets): ELEVENLABS_API_KEY, HEYGEN_API_KEY.
 * Without a HeyGen key or an anchor picture the anchor slot stays a placeholder; without an ElevenLabs key the
 * video is silent with estimated lengths. Either way the render still runs, so the layout can be checked.
 */
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { basename, join } from 'node:path'

const [specPath] = process.argv.slice(2)
if (!specPath) throw new Error('usage: make-test.mjs <spec.json>')
const spec = JSON.parse(readFileSync(specPath, 'utf8'))
const PUB = 'public/run'
mkdirSync(PUB, { recursive: true })
mkdirSync('out', { recursive: true })

const EL = process.env.ELEVENLABS_API_KEY
const HG = process.env.HEYGEN_API_KEY
/** Voices picked from the ElevenLabs library (news anchors). Override with NEWSROOM_VOICE_HI / _EN. */
const VOICE = {
  hi: process.env.NEWSROOM_VOICE_HI || 'onQAwbsky3pmzMu2uapN', // Mitali, live news bulletin (Hindi)
  en: process.env.NEWSROOM_VOICE_EN || 'v94rb3DMOvQwADJySFrY', // Vidya, news anchor (Indian English)
}
const TTS_MODEL = process.env.NEWSROOM_TTS_MODEL || 'eleven_multilingual_v2'
const ANCHOR_IMG = `assets/anchor-${spec.lang}.jpg`

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const log = (...a) => console.log('[newsroom]', ...a)

function seconds(file) {
  const out = execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file]).toString().trim()
  return Number(out)
}

async function speak(seg) {
  const res = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${VOICE[spec.lang]}/with-timestamps?output_format=mp3_44100_128`, {
    method: 'POST',
    headers: { 'xi-api-key': EL, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      text: seg.text,
      model_id: TTS_MODEL,
      language_code: spec.lang,
      voice_settings: { stability: 0.55, similarity_boost: 0.8, style: 0.25, use_speaker_boost: true, speed: 1.0 },
    }),
  })
  if (!res.ok) throw new Error(`ElevenLabs ${res.status}: ${(await res.text()).slice(0, 300)}`)
  const j = await res.json()
  const file = join(PUB, `${seg.id}.mp3`)
  writeFileSync(file, Buffer.from(j.audio_base64, 'base64'))
  writeFileSync(join(PUB, `${seg.id}.align.json`), JSON.stringify(j.alignment ?? null))
  return file
}

async function heygen(path, init) {
  const res = await fetch(`https://api.heygen.com${path}`, { ...init, headers: { 'X-Api-Key': HG, ...(init?.headers ?? {}) } })
  const body = await res.text()
  if (!res.ok) throw new Error(`HeyGen ${path} ${res.status}: ${body.slice(0, 300)}`)
  return JSON.parse(body)
}

async function upload(file) {
  const form = new FormData()
  form.append('file', new Blob([readFileSync(file)]), basename(file))
  const j = await heygen('/v3/assets', { method: 'POST', body: form })
  return j.data.asset_id
}

async function anchorClip(seg, imageAsset) {
  const audioAsset = await upload(join(PUB, `${seg.id}.mp3`))
  const j = await heygen('/v3/videos', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      type: 'image',
      image: { type: 'asset_id', asset_id: imageAsset },
      audio_asset_id: audioAsset,
      resolution: '1080p',
      aspect_ratio: 'auto',
      expressiveness: process.env.NEWSROOM_EXPRESSIVENESS || 'low',
      motion_prompt: 'Professional television news anchor standing in a studio: serious, composed, confident; natural blinking, small head movements, occasional measured hand gesture while holding a tablet. Minimal smiling.',
    }),
  })
  const id = j.data?.video_id ?? j.video_id
  log(`anchor ${seg.id}: video ${id}`)
  for (let i = 0; i < 120; i++) {
    await sleep(10_000)
    const s = await heygen(`/v3/videos/${id}`, { method: 'GET' })
    const d = s.data ?? s
    if (d.status === 'completed') {
      const mp4 = join(PUB, `${seg.id}.mp4`)
      writeFileSync(mp4, Buffer.from(await (await fetch(d.video_url)).arrayBuffer()))
      return mp4
    }
    if (d.status === 'failed') throw new Error(`HeyGen video ${id} failed: ${JSON.stringify(d.error ?? d).slice(0, 300)}`)
  }
  throw new Error(`HeyGen video ${id} still not ready after 20 minutes`)
}

log(`keys found: ElevenLabs ${!!EL}, HeyGen ${!!HG}`)

// 1. Voice and real lengths
for (const seg of spec.segments) {
  if (!EL) { log('no ElevenLabs key: silent test, estimated lengths'); break }
  const file = await speak(seg)
  seg.audio = file.replace(/^public\//, '')
  seg.duration = Math.round((seconds(file) + 0.35) * 100) / 100
  log(`voice ${seg.id}: ${seg.duration}s`)
}

// 2. Anchor clips
if (HG && EL && existsSync(ANCHOR_IMG)) {
  try {
    const imageAsset = await upload(ANCHOR_IMG)
    for (const seg of spec.segments.filter((s) => s.role === 'anchor')) {
      const mp4 = await anchorClip(seg, imageAsset)
      seg.anchorVideo = mp4.replace(/^public\//, '')
    }
  } catch (e) {
    // The voice and graphics are still worth reviewing: render with the anchor slot empty.
    console.log(`[newsroom] ANCHOR FAILED, rendering without the anchor: ${e.message}`)
    for (const seg of spec.segments) delete seg.anchorVideo
    process.exitCode = 0
  }
} else {
  log(`anchor placeholder (HeyGen key: ${!!HG}, voice: ${!!EL}, picture ${ANCHOR_IMG}: ${existsSync(ANCHOR_IMG)})`)
}

// 3. Render the full video and the Short
const props = join(PUB, 'spec.json')
writeFileSync(props, JSON.stringify({ spec }))
const total = spec.segments.reduce((a, s) => a + s.duration, 0)
log(`rendering ${total.toFixed(1)}s`)
for (const [comp, out] of [['NewsLong', 'out/news-long.mp4'], ['NewsShort', 'out/news-short.mp4']]) {
  execFileSync('npx', ['remotion', 'render', 'src/Root.tsx', comp, out, `--props=${props}`, '--concurrency=2', '--log=info'], { stdio: 'inherit' })
}
writeFileSync('out/spec.resolved.json', JSON.stringify(spec, null, 2))
log('done: out/news-long.mp4, out/news-short.mp4 (nothing was posted)')
