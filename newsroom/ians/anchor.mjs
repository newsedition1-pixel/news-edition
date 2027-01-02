/**
 * The NewsEdition walking anchor for IANS news packages (owner 31 Dec 2026: "bilkul professional hona chahiye anchor ko walking
 * movement me news present krni hai", picked option 1 "HeyGen behtar lip sync", then "code bnado and live krdo").
 *
 * The anchor (assets/anchor-hi.jpg, the look the owner picked on 20 Dec) walks toward the camera and speaks in Hindi:
 *   - library: two walking, talking shots made once from the photo with HeyGen Video (image_to_video, 9:16, 1080p);
 *   - intro: the fixed greeting below, lip-synced once (HeyGen lipsync, precision) and kept;
 *   - sign-off: no anchor (owner 31 Dec 2026: "Anchor ka sign off Rhne do sirf visual chalte rhe and voice over sign off krde"):
 *     the same voice says OUTRO over the last clip's closing seconds (ians_package.py mixes it in);
 *   - headline: each package's own opening line (the plan's hook), voiced by ElevenLabs (Mitali) and lip-synced onto a library
 *     shot. This is the only paid call per package (about 6 s of lip sync, about $0.60).
 * The shots and the fixed lines live in anchor-cache/ (kept between runs by actions/cache in ians-auto.yml); when the cache is
 * gone they are made again (about $3 once). Everything is checked against the sample of 31 Dec 2026: the source shot is cut to
 * the line's length before the lip sync (a silent tail left the mouth moving), and the result is cut to the spoken part.
 * Any failure returns null and the package goes out as before, without the anchor. IANS_ANCHOR=off turns it off.
 * YouTube: every reel-post upload is declared "altered or synthetic" (youtube.mjs). No "made by AI" line in captions (owner).
 */
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync, renameSync } from 'node:fs'
import { join } from 'node:path'

const CACHE = 'anchor-cache'
const SHOTS = 'v1' // the walking shots (made once)
const VERSION = 'v2' // the lip-synced lines: v2 starts on the talking part of the shot (31 Dec 2026 test)
// Hold (31 Dec 2026): packages use the anchor only after the owner has seen a passing test of v2. `prepare` ignores the hold.
const READY = false
const TALK_FROM = 4.0 // seconds into a walking shot where she is already speaking; the first seconds are the still photo coming to life
const TALK_MIN = 3.0 // a line must start at least this far in, so the longest line is about 6.6 s
const VOICE = process.env.NEWSROOM_VOICE_HI || 'onQAwbsky3pmzMu2uapN' // Mitali, live news bulletin (Hindi)
export const INTRO = 'नमस्कार, न्यूज़ एडिशन में आपका स्वागत है।'
export const OUTRO = 'ऐसी ही ख़बरों के लिए न्यूज़ एडिशन को फॉलो करें। नमस्कार।'
const LOOK = 'The same news anchor, black blazer, shoulder-length dark hair, holding a plain matte grey tablet with a blank back (no logo, no brand mark of any kind), in a modern TV news studio with blue and red screens.'
const WALKS = [
  'She walks slowly and confidently toward the camera while speaking to the viewers, presenting the news in Hindi in a calm, warm, professional way. Her lips and jaw move clearly as she talks, natural blinks and small head movements, eyes on the lens. The camera dollies backward smoothly, framing her from the knees up, face well lit and sharp.',
  'She walks toward the camera at a relaxed pace, turning her eyes from the studio screens to the lens and speaking to the viewers like a news presenter, lips and jaw moving clearly, one hand gesturing gently. Smooth backward dolly, framing from the waist up, face sharp.',
]

const log = (...a) => console.log('[anchor]', ...a)
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const secs = (f) => Number(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', f]).toString().trim())
const ff = (args) => execFileSync('ffmpeg', ['-y', '-v', 'error', ...args], { stdio: 'inherit' })

export function anchorOn(env = process.env, prepare = false) {
  return (READY || prepare) && env.IANS_ANCHOR !== 'off' && !!env.HEYGEN_API_KEY && !!env.ELEVENLABS_API_KEY
}

async function heygen(path, init = {}) {
  const res = await fetch(`https://api.heygen.com${path}`, { ...init, headers: { 'x-api-key': process.env.HEYGEN_API_KEY, ...(init.headers ?? {}) }, signal: AbortSignal.timeout(120_000) })
  const body = await res.text()
  if (!res.ok) throw new Error(`HeyGen ${path} ${res.status}: ${body.slice(0, 300)}`)
  return JSON.parse(body)
}

async function upload(file, type) {
  const form = new FormData()
  form.append('file', new Blob([readFileSync(file)], { type }), file.split('/').pop())
  return (await heygen('/v3/assets', { method: 'POST', body: form })).data.asset_id
}

async function save(url, file) {
  const r = await fetch(url, { signal: AbortSignal.timeout(180_000) })
  if (!r.ok) throw new Error(`download ${r.status}`)
  writeFileSync(file, Buffer.from(await r.arrayBuffer()))
}

/** Polls a HeyGen job until it ends; returns its data. Paid calls are never re-sent here. */
async function waitFor(path, label, minutes = 20) {
  for (let i = 0; i < minutes * 4; i++) {
    const s = (await heygen(path)).data
    if (s.status === 'completed' || s.status === 'success') return s
    if (s.status === 'failed' || s.status === 'cancelled') throw new Error(`${label} ${s.status}: ${s.failure_message ?? ''}`.trim())
    await sleep(15_000)
  }
  throw new Error(`${label} timed out`)
}

/** One line as an MP3, trimmed; returns its seconds. The TV packages read in another voice and model (ians/tv-anchor.mjs); settings null = the voice's own. */
export async function speak(text, file, { voice = VOICE, model = 'eleven_multilingual_v2', settings = { stability: 0.55, similarity_boost: 0.8, style: 0.25, use_speaker_boost: true, speed: 1.0 }, onCost } = {}) {
  const res = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${voice}?output_format=mp3_44100_128`, {
    method: 'POST',
    headers: { 'xi-api-key': process.env.ELEVENLABS_API_KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify({ text, model_id: model, language_code: 'hi', ...(settings ? { voice_settings: settings } : {}) }),
    signal: AbortSignal.timeout(90_000),
  })
  if (!res.ok) throw new Error(`ElevenLabs ${res.status}: ${(await res.text()).slice(0, 200)}`)
  const cost = Number(res.headers.get('character-cost'))
  if (onCost && cost > 0) onCost(cost)
  writeFileSync(file, Buffer.from(await res.arrayBuffer()))
  // Trim the voice's own silence at both ends, so the mouth and the words start and stop together.
  const t = `${file}.trim.mp3`
  ff(['-i', file, '-af', 'silenceremove=start_periods=1:start_threshold=-45dB:start_silence=0.05,areverse,silenceremove=start_periods=1:start_threshold=-45dB:start_silence=0.12,areverse', '-ar', '44100', t])
  renameSync(t, file)
  return secs(file)
}

/** The 9:16 start frame: the owner's anchor photo, cut around her and scaled to 1080x1920. */
function startFrame() {
  const out = join(CACHE, 'anchor-9x16.jpg')
  if (!existsSync(out)) ff(['-i', 'assets/anchor-hi.jpg', '-vf', 'crop=ih*9/16:ih:iw*0.66-ih*9/32:0,scale=1080:1920:flags=lanczos', '-q:v', '2', out])
  return out
}

async function libraryShot(i) {
  const file = join(CACHE, `walk-${SHOTS}-${i}.mp4`)
  if (existsSync(file)) return file
  const img = await upload(startFrame(), 'image/jpeg')
  const v = await heygen('/v3/models/videos', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Idempotency-Key': `ne-anchor-walk-${SHOTS}-${i}-${process.env.GITHUB_RUN_ID ?? Date.now()}` },
    body: JSON.stringify({ mode: 'image_to_video', model: 'heygen-video-1', prompt: `${LOOK} ${WALKS[i]} Studio ambience only, no music.`, image: { type: 'asset_id', asset_id: img }, resolution: '1080p', duration: 10 }),
  })
  log(`library shot ${i}: made (paid, about $0.75), HeyGen video ${v.data.video_id}`)
  const s = await waitFor(`/v3/models/videos/${v.data.video_id}`, `library shot ${i}`)
  await save(s.video_url, `${file}.part`)
  renameSync(`${file}.part`, file)
  return file
}

/** Lip-syncs one spoken line onto a library shot and adds the graphics. Returns the finished part. */
async function line(text, shot, out, label, tag) {
  mkdirSync('out', { recursive: true })
  const voice = `out/anchor-${tag}.mp3`
  const L = await speak(text, voice)
  const room = secs(shot)
  if (L > room - TALK_MIN - 0.4) throw new Error(`line too long for the shot (${L.toFixed(1)} s): ${text}`)
  const len = (L + 0.3).toFixed(2)
  // Start where she is already speaking (the 31 Dec test: from 0 s the mouth stayed shut for the first 4 s), as late as the
  // line allows. The shot cut to the line's length, with the line on it: the lip sync finds the speaker and has no silent tail.
  const from = Math.max(0, Math.min(TALK_FROM, room - L - 0.4)).toFixed(2)
  const src = `out/anchor-${tag}-src.mp4`
  ff(['-ss', from, '-i', shot, '-i', voice, '-filter_complex', `[1:a]apad=whole_dur=${len}[a]`, '-map', '0:v', '-map', '[a]', '-t', len, '-c:v', 'libx264', '-crf', '16', '-preset', 'fast', '-c:a', 'aac', '-b:a', '192k', '-ar', '44100', src])
  const asset = await upload(src, 'video/mp4')
  const audio = await upload(voice, 'audio/mpeg')
  const l = await heygen('/v3/lipsyncs', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Idempotency-Key': `ne-anchor-${tag}-${process.env.GITHUB_RUN_ID ?? Date.now()}` },
    body: JSON.stringify({ video: { type: 'asset_id', asset_id: asset }, audio: { type: 'asset_id', asset_id: audio }, mode: 'precision', title: `NewsEdition anchor ${tag}`, disable_music_track: true }),
  })
  log(`lip sync ${tag}: ${L.toFixed(1)} s (paid, about $${(L * 0.1).toFixed(2)})`)
  const s = await waitFor(`/v3/lipsyncs/${l.data.lipsync_id}`, `lip sync ${tag}`)
  const raw = `out/anchor-${tag}-sync.mp4`
  await save(s.video_url, raw)
  // Only the spoken part (plus a breath), with our own voice track, so nothing silent shows a moving mouth.
  const cut = `out/anchor-${tag}-cut.mp4`
  ff(['-i', raw, '-i', voice, '-map', '0:v', '-map', '1:a', '-t', (L + 0.15).toFixed(2), '-c:v', 'libx264', '-crf', '16', '-preset', 'fast', '-c:a', 'aac', '-b:a', '192k', '-ar', '44100', cut])
  execFileSync('python3', ['ians/anchor_card.py', cut, text, out, '--label', label], { stdio: 'inherit' })
  return out
}

async function fixed(name, text, shotIndex) {
  const out = join(CACHE, `${name}-${VERSION}.mp4`)
  if (existsSync(out)) return out
  const made = await line(text, await libraryShot(shotIndex), `${out}.part.mp4`, '', name)
  renameSync(made, out)
  return out
}

/** The voice-over sign-off (ElevenLabs only, no HeyGen), kept in the cache. Returns the MP3 path, or null without a key. */
export async function signoffVoice() {
  if (process.env.IANS_ANCHOR === 'off' || !process.env.ELEVENLABS_API_KEY) return null
  try {
    mkdirSync(CACHE, { recursive: true })
    const file = join(CACHE, `signoff-${VERSION}.mp3`)
    if (!existsSync(file)) { await speak(OUTRO, `${file}.part.mp3`); renameSync(`${file}.part.mp3`, file) }
    return file
  } catch (e) {
    log(`sign-off voice not made (${e.message})`)
    return null
  }
}

/** The anchor's spoken headline: the hook as one sentence the anchor reads. */
export function headlineText(hook) {
  const h = String(hook ?? '').replace(/\s+/g, ' ').trim()
  return h ? `आज की बड़ी ख़बर। ${h}` : ''
}

/**
 * The anchor parts of one package: { before: [intro, headline], after: [] } as 1080x1920 MP4 files, or null when the anchor
 * is off or anything failed (the package then goes out without it).
 */
export async function anchorParts(hook, kind, prepare = false) {
  if (!anchorOn(process.env, prepare)) { log('off (held until the owner approves the v2 test, IANS_ANCHOR is "off", or a key is missing)'); return null }
  try {
    mkdirSync(CACHE, { recursive: true })
    const day = Math.floor(Date.now() / 86_400_000)
    for (let i = 0; i < WALKS.length; i++) await libraryShot(i) // made once, then kept in the cache
    const intro = await fixed('intro', INTRO, 0)
    const before = [intro]
    const text = headlineText(hook)
    if (text) {
      try {
        const shot = await libraryShot((day + (kind === 'roundup' ? 1 : 0)) % WALKS.length)
        const label = kind === 'roundup' ? 'आज UP में क्या हुआ' : 'आज की बड़ी ख़बर'
        try {
          before.push(await line(text, shot, 'out/anchor-headline.mp4', label, 'headline'))
        } catch (e) {
          if (!/too long/.test(e.message)) throw e
          before.push(await line(String(hook).trim(), shot, 'out/anchor-headline.mp4', label, 'headline'))
        }
      } catch (e) {
        log(`headline line not made (${e.message}); intro only`)
      }
    }
    log(`anchor parts ready: ${before.length + 1}`)
    return { before, after: [] }
  } catch (e) {
    log(`not used this time: ${e.message}`)
    return null
  }
}

/** node ians/anchor.mjs prepare: makes the library and the fixed lines ahead of the first package. */
if (process.argv[1]?.endsWith('anchor.mjs') && process.argv[2] === 'prepare') {
  // A test headline as well, so the first look shows all three kinds of anchor part. Posts nothing.
  const r = await anchorParts(process.argv[3] || 'क्या 2027 के चुनाव से पहले यूपी की राजनीति में बड़ा बदलाव होगा?', 'pair', true)
  if (!r) process.exit(1)
  log(`prepared: ${[...r.before, ...r.after].join(', ')}; sign-off voice: ${await signoffVoice()}`)
}
