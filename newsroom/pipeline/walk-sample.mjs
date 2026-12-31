/**
 * ONE private sample of the walking anchor (posts nothing):
 * Hindi line (ElevenLabs) -> walking clip from the anchor photo (HeyGen Video, image_to_video)
 * -> lip sync of that line onto the clip (HeyGen lipsync, precision) -> 16:9 + 9:16 files.
 * Keys come from GitHub secrets: ELEVENLABS_API_KEY, HEYGEN_API_KEY. No automatic retries of paid calls.
 */
import { writeFileSync, readFileSync, mkdirSync } from 'node:fs'
import { execFileSync } from 'node:child_process'

const EL = process.env.ELEVENLABS_API_KEY
const HG = process.env.HEYGEN_API_KEY
const OUT = 'out'
mkdirSync(OUT, { recursive: true })
const log = (...a) => console.log('[walk]', ...a)
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const LINE = 'नमस्कार, न्यूज़ एडिशन में आपका स्वागत है। मैं आपको बताऊँगी दिन की सबसे बड़ी ख़बरें, सीधे उत्तर प्रदेश से। चलिए, शुरू करते हैं।'
const PROMPT = 'The news anchor walks slowly and confidently toward the camera across the glossy studio floor while speaking to the viewers, presenting the news in Hindi in a natural, calm, professional way: her lips and jaw move clearly as she talks, with small natural head movements and blinks, looking straight into the lens. She holds a plain matte grey tablet with a blank back, no logo, no camera bump, no brand mark of any kind. The camera dollies backward smoothly to keep her framed from the knees up, her face well lit and sharp. Realistic walking, realistic body weight. Studio ambience, no music.'

async function heygen(path, init = {}) {
  const res = await fetch(`https://api.heygen.com${path}`, { ...init, headers: { 'x-api-key': HG, ...(init.headers ?? {}) } })
  const body = await res.text()
  if (!res.ok) throw new Error(`HeyGen ${path} ${res.status}: ${body.slice(0, 400)}`)
  return JSON.parse(body)
}
async function upload(file, name, type) {
  const form = new FormData()
  form.append('file', new Blob([readFileSync(file)], { type }), name)
  const j = await heygen('/v3/assets', { method: 'POST', body: form })
  return j.data.asset_id
}
async function save(url, file) {
  const r = await fetch(url)
  if (!r.ok) throw new Error(`download ${r.status}`)
  writeFileSync(file, Buffer.from(await r.arrayBuffer()))
}
const secs = (f) => Number(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', f]).toString().trim())

// 1. Voice
const tts = await fetch('https://api.elevenlabs.io/v1/text-to-speech/onQAwbsky3pmzMu2uapN?output_format=mp3_44100_128', {
  method: 'POST',
  headers: { 'xi-api-key': EL, 'Content-Type': 'application/json' },
  body: JSON.stringify({ text: LINE, model_id: 'eleven_multilingual_v2', language_code: 'hi',
    voice_settings: { stability: 0.55, similarity_boost: 0.8, style: 0.25, use_speaker_boost: true, speed: 1.0 } }),
})
if (!tts.ok) throw new Error(`ElevenLabs ${tts.status}: ${(await tts.text()).slice(0, 300)}`)
writeFileSync(`${OUT}/line.mp3`, Buffer.from(await tts.arrayBuffer()))
const voiceLen = secs(`${OUT}/line.mp3`)
log('voice seconds', voiceLen)

// 2. Walking clip (one paid call; reuses an earlier clip when REUSE_WALK_ID is set)
let walk
let vid = process.env.REUSE_WALK_ID
if (!vid) {
  const img = await upload('assets/anchor-hi.jpg', 'anchor-hi.jpg', 'image/jpeg')
  const dur = Math.min(15, Math.max(5, Math.ceil(voiceLen + 1)))
  const v = await heygen('/v3/models/videos', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Idempotency-Key': `walk-sample-${process.env.GITHUB_SHA}` },
    body: JSON.stringify({ mode: 'image_to_video', model: 'heygen-video-1', prompt: PROMPT, image: { type: 'asset_id', asset_id: img }, resolution: '1080p', duration: dur }),
  })
  vid = v.data.video_id
}
log('walk clip', vid)
for (let i = 0; i < 120; i++) {
  const s = (await heygen(`/v3/models/videos/${vid}`)).data
  log('walk status', s.status)
  if (s.status === 'completed') { walk = s; break }
  if (s.status === 'failed' || s.status === 'cancelled') throw new Error(`walk clip ${s.failure_code}: ${s.failure_message}`)
  await sleep(15000)
}
if (!walk) throw new Error('walk clip timed out')
await save(walk.video_url, `${OUT}/walk-raw.mp4`)
const walkLen = secs(`${OUT}/walk-raw.mp4`)
// The lip sync needs audio and video of about the same length: start the line 0.5 s in, pad the rest with silence.
execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-i', `${OUT}/line.mp3`, '-af', `adelay=500|500,apad=whole_dur=${walkLen.toFixed(2)}`, '-t', walkLen.toFixed(2), '-ar', '44100', `${OUT}/line-padded.mp3`])
log('walk seconds', walkLen, 'padded audio', secs(`${OUT}/line-padded.mp3`))

// 3. Lip sync (one paid call)
let lid = process.env.FETCH_LIPSYNC_ID
if (!lid) {
const audio = await upload(`${OUT}/line-padded.mp3`, 'line-padded.mp3', 'audio/mpeg')
// The lip sync looks for a speaker in the clip's own sound, so put the line on the clip first.
execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-i', `${OUT}/walk-raw.mp4`, '-i', `${OUT}/line-padded.mp3`, '-map', '0:v', '-map', '1:a', '-c:v', 'copy', '-c:a', 'aac', '-shortest', `${OUT}/walk-voiced.mp4`])
const voiced = await upload(`${OUT}/walk-voiced.mp4`, 'walk-voiced.mp4', 'video/mp4')
const l = await heygen('/v3/lipsyncs', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', 'Idempotency-Key': `walk-lipsync-${process.env.GITHUB_SHA}` },
  body: JSON.stringify({ video: { type: 'asset_id', asset_id: voiced }, audio: { type: 'asset_id', asset_id: audio }, mode: process.env.LIPSYNC_MODE || 'precision', title: 'walk sample', disable_music_track: true }),
})
lid = l.data.lipsync_id
}
log('lipsync', lid)
let done
for (let i = 0; i < 160; i++) {
  await sleep(15000)
  const s = (await heygen(`/v3/lipsyncs/${lid}`)).data
  log('lipsync status', s.status)
  if (s.status === 'completed' || s.status === 'success') { done = s; break }
  if (s.status === 'failed' || s.status === 'cancelled') throw new Error(`lipsync failed: ${JSON.stringify(s).slice(0, 400)}`)
}
if (!done) throw new Error('lipsync timed out')
log('lipsync result keys', Object.keys(done).join(','))
const url = done.video_url || done.url || done.output_url || done.result_url
if (!url) throw new Error(`no lipsync url: ${JSON.stringify(done).slice(0, 600)}`)
await save(url, `${OUT}/walk-lipsync.mp4`)
