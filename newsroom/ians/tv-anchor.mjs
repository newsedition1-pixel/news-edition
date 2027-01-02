/**
 * The seated studio anchor of the TV-style packages and what she may cost (owner 2 Jan 2027: the anchor is a must, "ye theek hai yahi
 * rkho" to the take of 3:14 PM, then "3" = a new clip of her in all five packages a day).
 *
 * The approved take came from HeyGen Avatar 6 Turbo with one picture of her (assets/anchor-tv.jpg) and the voice Kanika. In
 * ElevenLabs' app that model is paid from the plan's credits, but ElevenLabs' public API does not offer it (and its video API needs the
 * Pro plan), so the daily clips come from HeyGen's own API with the same model: about $0.05 a second at 1080p, from HeyGen's prepaid
 * wallet. So a new clip costs nothing on ElevenLabs but its voice.
 *
 * The guard (mayMake): the wallet must be readable, prepaid without automatic top-up (then nothing can be charged beyond what is in
 * it), and keep IANS_TV_ANCHOR_RESERVE dollars (default 2); at most 5 new clips a day and one more try a day in all. Whatever the
 * reason, without a new clip the package opens with the ready greeting (assets/anchor-tv-greeting.mp4, cut from the approved take)
 * and the narrator tells the headline over footage. A paid call is never repeated by itself.
 *
 * The narrator's credits cannot be read with the key the site has, so the TV packages keep to a daily share of them
 * (voiceBudget) and read with the half-price model of the same voice once it is used up; the anchor's own line stays full price.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { speak } from './anchor.mjs'
import { measure } from '../pipeline/quality.mjs'

export const PICTURE = 'assets/anchor-tv.jpg'
export const GREETING_CLIP = 'assets/anchor-tv-greeting.mp4'
export const KANIKA = 'y2H4TwIU5I2L0JXOdBeX'
const MODEL = 'heygen-avatar-6-turbo'
const MOTION = 'Professional TV news anchor speaking to camera with clear, precise natural lip sync, lips closing fully on p, b and m sounds, mouth at rest in pauses, blinking, subtle head movement, calm serious delivery.'
export const USD_S = 0.05
export const CLIPS_A_DAY = 5
export const RETAKES_A_DAY = 1
/** Longest opening line: what is paid by the second stays near 10 seconds. */
export const CLIP_MAX_S = 13

const STATE = 'ians-tv/state.json'
const istDay = (now) => new Date(now + 330 * 60_000).toISOString().slice(0, 10)
/** Today's use: { day, clips, retakes, voice }. */
export function todayState(saved, now = Date.now()) {
  const day = istDay(now)
  const n = (v) => (Number.isFinite(v) && v >= 0 ? v : 0)
  return saved?.day === day ? { day, clips: n(saved.clips), retakes: n(saved.retakes), voice: n(saved.voice) } : { day, clips: 0, retakes: 0, voice: 0 }
}
export function readState(now = Date.now()) { try { return todayState(JSON.parse(readFileSync(STATE, 'utf8')), now) } catch { return todayState(null, now) } }
export function saveState(s) { mkdirSync('ians-tv', { recursive: true }); writeFileSync(STATE, JSON.stringify(s)) }

/** What a clip of this voice costs in dollars: whole seconds are paid. */
export const clipCost = (seconds) => Math.ceil(seconds) * USD_S

/** Whether a new clip of the anchor may be made now. wallet = { balance, prepaid } or null when it could not be read; measurable = her lips can be checked in this run. */
export function mayMake({ mode, kind, hour, state, wallet, seconds, retake = false, reserve = 2, measurable = true }) {
  if (mode === 'off' || mode === 'fixed') return { ok: false, why: `new anchor clips are off (IANS_TV_ANCHOR is "${mode}")` }
  if (mode === 'two' && !(kind === 'roundup' || (kind === 'pair' && hour >= 15))) return { ok: false, why: 'a new anchor clip only at 5:30 and 9:30 PM (IANS_TV_ANCHOR is "two")' }
  if (seconds > CLIP_MAX_S) return { ok: false, why: `the opening is ${seconds.toFixed(1)} s long, at most ${CLIP_MAX_S}` }
  if (!measurable) return { ok: false, why: 'the lips of a new clip could not be checked in this run' }
  if (retake ? state.retakes >= RETAKES_A_DAY : state.clips >= CLIPS_A_DAY) return { ok: false, why: retake ? 'today\'s one extra try is used' : `today's ${CLIPS_A_DAY} new clips are used` }
  if (!wallet) return { ok: false, why: 'the HeyGen balance could not be read' }
  if (!wallet.prepaid) return { ok: false, why: 'the HeyGen wallet tops itself up, so a clip could cost more than what is in it' }
  const cost = clipCost(seconds)
  if (wallet.balance - cost < reserve) return { ok: false, why: `$${wallet.balance.toFixed(2)} left on HeyGen: a clip ($${cost.toFixed(2)}) would go below the reserve of $${reserve}` }
  return { ok: true, cost }
}

/** The wallet as HeyGen's GET /v3/users/me tells it; null when it is not a wallet that can be read. */
export function readWallet(answer) {
  const w = answer?.data?.wallet
  const balance = Number(w?.remaining_balance)
  if (answer?.data?.billing_type !== 'wallet' || w?.remaining_balance == null || !Number.isFinite(balance) || w.currency !== 'usd') return null
  return { balance, prepaid: w.auto_reload?.enabled === false }
}

/**
 * ElevenLabs credits the TV narrator may use in a day at full price: what is left on 2 Jan (57,900) over the days to the reset on 20 Jan,
 * less about 1,500 a day for the bulletin and the other voices; afterwards a month's 128,087 in the same way.
 */
export const voiceBudget = (now = Date.now(), raw = '') => { const n = Number(raw); return raw !== '' && n >= 0 && Number.isFinite(n) ? n : now < Date.UTC(2027, 0, 20, 3, 17) ? 1700 : 2700 }
/** Credits a character: 0.44 at full price, 0.23 at half (measured 2 Jan 2027: 21 and 11 for 48 characters). */
const FULL = 0.44
const HALF = 0.23
/** The narrator's model for a script: full price while the day's later packages can still be read at half price within the budget. */
export function voiceModel({ chars, used, left, budget }) {
  return used + chars * FULL + left * 1050 * HALF <= budget ? 'eleven_v4' : 'eleven_v4_turbo'
}

async function heygen(path, init = {}) {
  const res = await fetch(`https://api.heygen.com${path}`, { ...init, headers: { 'x-api-key': process.env.HEYGEN_API_KEY ?? '', ...(init.headers ?? {}) }, signal: AbortSignal.timeout(120_000) })
  const body = await res.text()
  if (!res.ok) throw new Error(`HeyGen ${path} ${res.status}: ${body.slice(0, 200)}`)
  return JSON.parse(body)
}
export const wallet = () => heygen('/v3/users/me').then(readWallet).catch(() => null)

async function upload(file, type) {
  const form = new FormData()
  form.append('file', new Blob([readFileSync(file)], { type }), file.split('/').pop())
  return (await heygen('/v3/assets', { method: 'POST', body: form })).data.asset_id
}

/** One line in Kanika's voice; returns its seconds and adds what it cost to the day's use. */
export async function say(text, file, model, state) {
  let credits = text.length * (model === 'eleven_v4' ? FULL : HALF)
  const seconds = await speak(text, file, { voice: KANIKA, model, settings: null, onCost: (n) => { credits = n } })
  state.voice += credits
  saveState(state)
  return seconds
}

/** A clip that cannot be used: the wrong length or size, or a picture that stands still while she speaks. */
export function clipFault(m, seconds) {
  if (!m.hasAudio || m.width < 1280 || Math.abs(m.width / m.height - 16 / 9) > 0.03) return `a picture of ${m.width}x${m.height}${m.hasAudio ? '' : ' without sound'}`
  if (Math.abs(m.duration - seconds) > 0.6) return `${m.duration.toFixed(1)} s for a voice of ${seconds.toFixed(1)} s`
  const still = (m.frozen ?? []).find(([a, b]) => (b ?? m.duration) - a > 1.5)
  return still ? `a standing picture from ${still[0].toFixed(1)} s` : ''
}

/** '' when her lips go with the voice (ians_lips.py), else why not. Not measured = not used: a clip whose lips miss must not go out. */
export function lipsFault(clip, voice, log = () => {}) {
  try {
    const r = JSON.parse(execFileSync('python3', ['ians/ians_lips.py', clip, voice], { stdio: ['ignore', 'pipe', 'inherit'] }).toString())
    log(`anchor: lips ${r.ok ? 'go with the voice' : 'do NOT go with the voice'} (match ${r.match ?? '?'}, shift ${r.lag ?? '?'} frames)`)
    return r.ok === true ? '' : r.why || 'lips not measured'
  } catch (e) { return `lips not measured (${String(e.message ?? e).slice(0, 80)})` }
}

/**
 * The anchor saying the opening (voice = an MP3 of `seconds`), as out (MP4), or null with the reason in the log: then the ready greeting
 * is used. Counted before it is sent, so a run that breaks off never leads to a second paid clip.
 */
export async function anchorClip({ voice, seconds, out, mode, kind, hour, state, log, measurable = true, env = process.env }) {
  const reserve = Number(env.IANS_TV_ANCHOR_RESERVE) > 0 ? Number(env.IANS_TV_ANCHOR_RESERVE) : 2
  for (const retake of [false, true]) {
    const purse = mode === 'off' || mode === 'fixed' ? null : await wallet()
    const may = mayMake({ mode, kind, hour, state, wallet: purse, seconds, retake, reserve, measurable })
    if (!may.ok) { log(`anchor: ready clip, ${may.why}`); return null }
    try {
      const image = await upload(PICTURE, 'image/jpeg')
      const audio = await upload(voice, 'audio/mpeg')
      state[retake ? 'retakes' : 'clips']++
      saveState(state)
      const v = await heygen('/v3/models/avatars', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Idempotency-Key': `ne-tv-${state.day}-${kind}-${hour}-${process.env.GITHUB_RUN_ID ?? Date.now()}${retake ? '-2' : ''}` },
        body: JSON.stringify({ model: MODEL, audio: { type: 'asset_id', asset_id: audio }, reference_images: [{ type: 'asset_id', asset_id: image }], resolution: '1080p', motion_prompt: MOTION }),
      })
      log(`anchor: new clip ${state.clips} of ${CLIPS_A_DAY} today${retake ? ', second try' : ''}, about $${may.cost.toFixed(2)}, $${purse.balance.toFixed(2)} on HeyGen before it`)
      const raw = await finished(v.data.video_id)
      const res = await fetch(raw, { signal: AbortSignal.timeout(180_000) })
      if (!res.ok) throw new Error(`download ${res.status}`)
      writeFileSync(`${out}.raw.mp4`, Buffer.from(await res.arrayBuffer()))
      // Her own voice file on her picture: the sound we paid for, at our quality.
      execFileSync('ffmpeg', ['-y', '-v', 'error', '-i', `${out}.raw.mp4`, '-i', voice, '-map', '0:v', '-map', '1:a', '-vf', 'fps=25', '-c:v', 'libx264', '-crf', '15', '-preset', 'fast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '192k', out])
      const fault = clipFault(measure(out), seconds) || lipsFault(out, voice, log)
      if (!fault) return out
      log(`anchor: clip not used, ${fault}`)
    } catch (e) {
      // No second paid call after a failure nobody has looked at: it may have been charged.
      log(`anchor: no clip (${String(e.message ?? e).slice(0, 160)}), the ready one is used`)
      return null
    }
  }
  return null
}

async function finished(id, minutes = 15) {
  for (let i = 0; i < minutes * 6; i++) {
    const s = (await heygen(`/v3/models/videos/${id}`)).data
    if (s.status === 'completed' || s.status === 'success') return s.video_url
    if (s.status === 'failed' || s.status === 'cancelled') throw new Error(`clip ${s.status}: ${s.failure_message ?? ''}`)
    await new Promise((r) => setTimeout(r, 10_000))
  }
  throw new Error('the clip took too long')
}

export const ready = () => existsSync(PICTURE) && existsSync(GREETING_CLIP)
