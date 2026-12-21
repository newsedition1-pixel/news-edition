/**
 * NewsEdition newsroom: makes one video (16:9) and its vertical Short from a spec. Posts nothing.
 *
 * Steps: voice for every segment (ElevenLabs, with word timings) -> real segment lengths ->
 * anchor clips for anchor segments (a HeyGen studio avatar when NEWSROOM_AVATAR_ID is set, else the talking photo,
 * with that voice) -> spec with media paths -> render.
 * Keys come from the environment (GitHub secrets): ELEVENLABS_API_KEY, HEYGEN_API_KEY.
 * Without a HeyGen key or an anchor picture the anchor slot stays a placeholder; without an ElevenLabs key the
 * video is silent with estimated lengths. Either way the render still runs.
 */
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { basename, join } from 'node:path'

const PUB = 'public/run'
const EL = process.env.ELEVENLABS_API_KEY
const HG = process.env.HEYGEN_API_KEY
/** Voices picked from the ElevenLabs library (news anchors). Override with NEWSROOM_VOICE_HI / _EN. */
const VOICE = {
  hi: process.env.NEWSROOM_VOICE_HI || 'onQAwbsky3pmzMu2uapN', // Mitali, live news bulletin (Hindi)
  en: process.env.NEWSROOM_VOICE_EN || 'v94rb3DMOvQwADJySFrY', // Vidya, news anchor (Indian English)
}
const TTS_MODEL = process.env.NEWSROOM_TTS_MODEL || 'eleven_multilingual_v2'

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const log = (...a) => console.log('[newsroom]', ...a)

function seconds(file) {
  const out = execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file]).toString().trim()
  return Number(out)
}

async function speak(seg, lang) {
  const res = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${VOICE[lang]}/with-timestamps?output_format=mp3_44100_128`, {
    method: 'POST',
    headers: { 'xi-api-key': EL, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      text: seg.text,
      model_id: TTS_MODEL,
      language_code: lang,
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

/**
 * A HeyGen studio avatar (a licensed, actor-recorded presenter with natural head and hand movement) reading the
 * segment's ElevenLabs voice. Used instead of the talking photo when NEWSROOM_AVATAR_ID is set.
 */
async function studioClip(seg, avatar) {
  // NEWSROOM_AVATAR_ID is a look id, optionally followed by @engine (e.g. avatar_iii) when the look needs one.
  const [avatarId, engine] = avatar.split('@')
  const audioAsset = await upload(join(PUB, `${seg.id}.mp3`))
  // The presenter in her own framing ("auto"; a 16:9 frame cut her face off), on a transparent background (WebM)
  // so the renderer puts her in the NewsEdition studio. Looks recorded without matting cannot be transparent:
  // those come back as MP4 on the studio's navy, scaled to fit.
  const base = { type: 'avatar', avatar_id: avatarId, audio_asset_id: audioAsset, resolution: '1080p', ...(engine ? { engine: { type: engine } } : {}) }
  let j
  let ext = 'webm'
  // HeyGen sometimes answers a moment of overload (5xx): ask again before giving up the transparent version, so
  // both presenter parts of a video look the same.
  for (let attempt = 1; !j && attempt <= 3; attempt++) {
    try {
      j = await heygen('/v3/videos', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...base, aspect_ratio: 'auto', output_format: 'webm' }) })
    } catch (e) {
      const busy = / 5\d\d:/.test(e.message)
      log(`studio anchor ${seg.id}: transparent request failed (try ${attempt}): ${e.message.slice(0, 120)}`)
      if (!busy) break
      await sleep(15_000 * attempt)
    }
  }
  if (!j) {
    log(`studio anchor ${seg.id}: no transparent version; asking for MP4 on navy`)
    ext = 'mp4'
    j = await heygen('/v3/videos', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...base, aspect_ratio: '16:9', fit: 'contain', background: { type: 'color', value: '#0F172A' } }) })
  }
  const id = j.data?.video_id ?? j.video_id
  if (!id) throw new Error(`HeyGen studio video: no id (${JSON.stringify(j).slice(0, 200)})`)
  log(`studio anchor ${seg.id}: video ${id}`)
  for (let i = 0; i < 120; i++) {
    await sleep(10_000)
    const s = await heygen(`/v3/videos/${id}`, { method: 'GET' })
    const d = s.data ?? s
    if (d.status === 'completed') {
      const file = join(PUB, `${seg.id}.${ext}`)
      writeFileSync(file, Buffer.from(await (await fetch(d.video_url)).arrayBuffer()))
      return file
    }
    if (d.status === 'failed') throw new Error(`HeyGen studio video ${id} failed: ${JSON.stringify(d.error ?? d).slice(0, 300)}`)
  }
  throw new Error(`HeyGen studio video ${id} still not ready after 20 minutes`)
}

export async function produce(spec, { outDir = 'out', tag = 'news', formats = ['NewsLong', 'NewsShort'] } = {}) {
  const ANCHOR_IMG = `assets/anchor-${spec.lang}.jpg`
  mkdirSync(PUB, { recursive: true })
  mkdirSync(outDir, { recursive: true })
  log(`keys found: ElevenLabs ${!!EL}, HeyGen ${!!HG}`)

  // 1. Voice and real lengths
  for (const seg of spec.segments) {
    if (!EL) { log('no ElevenLabs key: silent test, estimated lengths'); break }
    const file = await speak(seg, spec.lang)
    seg.audio = file.replace(/^public\//, '')
    seg.duration = Math.round((seconds(file) + 0.35) * 100) / 100
    log(`voice ${seg.id}: ${seg.duration}s`)
  }

  // 2. Anchor clips
  const AVATAR = (process.env.NEWSROOM_AVATAR_ID || '').trim()
  if (!spec.segments.some((s) => s.role === 'anchor')) {
    log('no anchor parts: voice-over bulletin, no HeyGen video')
  } else if (HG && EL && (AVATAR || existsSync(ANCHOR_IMG))) {
    try {
      const imageAsset = AVATAR ? null : await upload(ANCHOR_IMG)
      if (AVATAR) log(`studio avatar: ${AVATAR}`)
      for (const seg of spec.segments.filter((s) => s.role === 'anchor')) {
        const mp4 = AVATAR ? await studioClip(seg, AVATAR) : await anchorClip(seg, imageAsset)
        seg.anchorVideo = mp4.replace(/^public\//, '')
        // The clip's own size: HeyGen may return a frame of another shape than asked, which the renderer then fits.
        const [w, h] = execFileSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height', '-of', 'csv=p=0', mp4]).toString().trim().split(',').map(Number)
        if (w && h) seg.anchorSize = { w, h }
        seg.anchorAlpha = mp4.endsWith('.webm') || undefined
        log(`anchor ${seg.id}: ${w}x${h}${seg.anchorAlpha ? ' (transparent)' : ''}`)
        if (process.env.NEWSROOM_STILLS === '1') printFrame(mp4, `anchor-raw-${seg.id}`)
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
  for (const [comp, out] of [['NewsLong', join(outDir, `${tag}-long.mp4`)], ['NewsShort', join(outDir, `${tag}-short.mp4`)]].filter(([c]) => formats.includes(c))) {
    execFileSync('npx', ['remotion', 'render', 'src/Root.tsx', comp, out, `--props=${props}`, '--concurrency=2', '--log=info'], { stdio: 'inherit' })
  }
  writeFileSync(join(outDir, `${tag}.spec.json`), JSON.stringify(spec, null, 2))
  if (process.env.NEWSROOM_STILLS === '1') {
    if (formats.includes('NewsLong')) printStills('NewsLong', props, reviewFrames(spec), `${tag}-long`)
    if (formats.includes('NewsShort')) printStills('NewsShort', props, reviewFrames(spec).slice(0, 4), `${tag}-short`)
  }
  log(`rendered ${formats.join(', ')}`)
  return { long: join(outDir, `${tag}-long.mp4`), short: join(outDir, `${tag}-short.mp4`), spec }
}

/** Renders one vertical clip (a Short/Reel) from a spec whose voice and anchor media already exist. */
export function renderClip(spec, outFile) {
  const props = join(PUB, `clip-${basename(outFile, '.mp4')}.json`)
  writeFileSync(props, JSON.stringify({ spec }))
  execFileSync('npx', ['remotion', 'render', 'src/Root.tsx', 'NewsShort', outFile, `--props=${props}`, '--concurrency=2', '--log=error'], { stdio: 'inherit' })
  if (process.env.NEWSROOM_STILLS === '1' && /-short-1$/.test(basename(outFile, '.mp4'))) printStills('NewsShort', props, reviewFrames(spec).slice(0, 4), basename(outFile, '.mp4'))
  return outFile
}

/**
 * Review pictures for a test run: renders single frames and prints each as a small JPEG in base64 to the run log
 * (lines "[still name i/n] ..."), so a reviewer who can only read the log can still see the layout.
 */
export function printStills(comp, propsFile, frames, name, { half = true } = {}) {
  mkdirSync('out/stills', { recursive: true })
  for (const f of frames) {
    const png = `out/stills/${name}-${f}.png`
    const jpg = `out/stills/${name}-${f}.jpg`
    try {
      execFileSync('npx', ['remotion', 'still', 'src/Root.tsx', comp, png, `--frame=${f}`, `--props=${propsFile}`, '--log=error'], { stdio: 'inherit' })
      execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', png, '-vf', half ? 'scale=iw/2:-2' : 'scale=iw:-2', '-q:v', '6', jpg])
      const b64 = readFileSync(jpg).toString('base64')
      const parts = b64.match(/.{1,6000}/g) ?? []
      parts.forEach((p, i) => console.log(`[still ${name}-${f} ${i + 1}/${parts.length}] ${p}`))
    } catch (e) {
      log(`still ${name} ${f} failed: ${e.message}`)
    }
  }
}

/** Prints one frame (2 s in) of a media file to the log like printStills, for checking a clip as it came. */
export function printFrame(file, name) {
  try {
    mkdirSync('out/stills', { recursive: true })
    const jpg = `out/stills/${name}.jpg`
    // A transparent WebM is decoded with its alpha and laid on grey, so the framing and the cut-out both show.
    const input = file.endsWith('.webm') ? ['-c:v', 'libvpx-vp9', '-ss', '2', '-i', file] : ['-ss', '2', '-i', file]
    const vf = file.endsWith('.webm') ? 'color=c=gray:s=16x16[bg];[bg][0:v]scale2ref[bg2][v];[bg2][v]overlay,scale=-2:540' : 'scale=-2:540'
    execFileSync('ffmpeg', ['-y', '-loglevel', 'error', ...input, '-frames:v', '1', file.endsWith('.webm') ? '-filter_complex' : '-vf', vf, '-q:v', '6', jpg])
    const parts = readFileSync(jpg).toString('base64').match(/.{1,6000}/g) ?? []
    parts.forEach((p, i) => console.log(`[still ${name} ${i + 1}/${parts.length}] ${p}`))
  } catch (e) {
    log(`frame ${name} failed: ${e.message}`)
  }
}

/** Frames worth reviewing: about two seconds into every part, when its graphics have come in. */
export function reviewFrames(spec, fps = 30) {
  const out = []
  let at = 0
  for (const s of spec.segments) {
    const len = Math.max(1, Math.round(s.duration * fps))
    out.push(at + Math.min(len - 1, 60))
    at += len
  }
  return [...new Set(out)]
}
