#!/usr/bin/env node
/**
 * The quality gate every video passes before it is published (owner 1 Jan 2027: "news package ho bulletin ho ya other videos /
 * shots ho pahle tum check kroge ki accha bna hai … tabhi publish … bekaar and unprofessional bna hai to vo use nhi kroge").
 *
 * qualityGate(file, meta) looks at the FINISHED file: measures it here with ffmpeg (length, size, black and frozen pictures,
 * silence, loudness), then sends contact sheets of its frames, its sound and its script to the site (/api/video-check), where
 * the words are transcribed, rules are checked and a vision model reviews it like a TV news producer. The answer is
 * { pass, reasons, fixes, token }:
 *   - pass true: the file is remembered (its SHA-256), so uploadToYouTube accepts it, and `token` lets the site's publish
 *     routes accept it. Both refuse a public video without a pass, so a new route cannot forget the gate.
 *   - pass false: nothing may be published. `reasons` say why; the caller remakes the video and asks again, at most twice.
 *     Only a serious fault does that since 2 Jan 2027 (desks.ts KINDS). `repair` true: everything that holds it back can be mended
 *     in this very video with `fixes` (say in meta.repairs what you can mend: title, captions, length); send it again with `carry`
 *     in the meta, and with `heard` when its sound is the same, and only the desks concerned look again. `asked`: desks paid for.
 * When the check itself cannot run (site down, no OpenAI credit), the answer is pass false: nothing is published unchecked.
 * There is no switch that skips the check. Admin > IANS Video has the switch that stops all video publishing.
 *
 * meta: { id, kind, title, description?, caption?, subject?, script?: [{ headline, narration }], source?, attempt? }
 *   id    what the publish route is called with: a Reel's slug, "newsroom-<articleId>", "card-<id>", "xvideo-<slug>", "bulletin-<day>"
 *   kind  clip (one agency clip) · package (narrated news package, vertical) · package3d · package-wide (16:9 of a package)
 *         · textcard (text Reel) · card (statement card) · bulletin (long 16:9) · xvideo
 * Command line (for scripts in other languages): node pipeline/quality.mjs video.mp4 meta.json out.json → exit 0 pass, 3 fail.
 * Plain Node; needs ffmpeg and ffprobe.
 */
import { execFileSync, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { appendFileSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { site } from './site.mjs'

/** A run that ends because its video did not pass exits with this code, so the script that started it can remake the video. */
export const QUALITY_EXIT = 3

const passed = new Set()
const sha = (file) => createHash('sha256').update(readFileSync(file)).digest('hex')

/** Throws unless this very file passed the gate in this run (uploadToYouTube calls it for every public upload). */
export function assertPassed(file) {
  if (!passed.has(sha(file))) throw Object.assign(new Error('not uploaded: this file has not passed the quality check (pipeline/quality.mjs)'), { qualityBlock: true })
}

/** Which kind of video a Reel slug is (reel-post.mjs): package files carry "-pkg-" or "-package-", agency clips start with "ians-". */
export function kindOfSlug(slug) {
  if (/^ians-pkg-|-package(-|$)/.test(slug)) return 'package'
  return slug.startsWith('ians-') ? 'clip' : 'textcard'
}

const pairs = (text, start, end) => {
  const a = [...text.matchAll(start)].map((m) => Number(m[1]))
  const b = [...text.matchAll(end)].map((m) => Number(m[1]))
  return a.map((s, i) => [Math.max(0, s), b[i] ?? null])
}

/** Everything ffmpeg can say about the finished file. Stretches are [start, end] in seconds; an open end means "to the last frame". */
export function parseMeasure(probe, log) {
  const v = (probe.streams ?? []).find((s) => s.codec_type === 'video')
  const a = (probe.streams ?? []).find((s) => s.codec_type === 'audio')
  const duration = Number(probe.format?.duration ?? 0)
  const close = (list) => list.map(([s, e]) => [Math.round(s * 100) / 100, Math.round((e ?? duration) * 100) / 100])
  const last = (re) => { const m = [...log.matchAll(re)].pop(); return m && Number.isFinite(Number(m[1])) ? Number(m[1]) : null }
  const [n, d] = String(v?.avg_frame_rate ?? '0/1').split('/').map(Number)
  return {
    duration: Math.round(duration * 100) / 100,
    width: Number(v?.width ?? 0),
    height: Number(v?.height ?? 0),
    fps: d ? Math.round((n / d) * 100) / 100 : 0,
    hasAudio: !!a,
    audioDuration: Number(a?.duration ?? 0) || null,
    kbps: Math.round(Number(probe.format?.bit_rate ?? 0) / 1000),
    black: close([...log.matchAll(/black_start:([\d.]+) black_end:([\d.]+)/g)].map((m) => [Number(m[1]), Number(m[2])])),
    frozen: close(pairs(log, /freeze_start: ([\d.]+)/g, /freeze_end: ([\d.]+)/g)),
    silent: close(pairs(log, /silence_start: (-?[\d.]+)/g, /silence_end: ([\d.]+)/g)),
    cuts: [...log.matchAll(/scene_score/g)].length,
    lufs: last(/\bI:\s+(-?[\d.]+) LUFS/g),
    peak: last(/Peak:\s+(-?[\d.]+) dBFS/g),
  }
}

export function measure(file) {
  const probe = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=codec_type,codec_name,width,height,avg_frame_rate,duration:format=duration,bit_rate', '-of', 'json', file]).toString())
  // The picture is measured at a third of its size: the same findings, several times faster.
  const args = ['-hide_banner', '-nostats', '-i', file, '-vf', "scale=iw/3:-2,blackdetect=d=0.4:pix_th=0.10,freezedetect=n=-60dB:d=2,select='gt(scene,0.3)',metadata=print"]
  if ((probe.streams ?? []).some((s) => s.codec_type === 'audio')) args.push('-af', 'silencedetect=n=-45dB:d=1.5,ebur128=peak=true')
  const r = spawnSync('ffmpeg', [...args, '-f', 'null', '-'], { maxBuffer: 256 * 1024 * 1024 })
  if (r.status !== 0) throw new Error(`the file could not be read to its end: ${String(r.stderr ?? '').slice(-200)}`)
  return parseMeasure(probe, String(r.stderr))
}

/** How many frames are looked at: enough to see every part of a short, one about every 25 seconds of a bulletin. */
export function frameCountFor(kind, duration) {
  if (kind === 'card') return 4
  if (duration > 200) return Math.min(32, Math.max(20, Math.ceil(duration / 25)))
  return duration > 30 ? 12 : 8
}

/** Times of the frames: the opening, the last second, and evenly spread ones between. */
export function frameTimesFor(duration, n) {
  const first = Math.min(0.6, duration / 4)
  const last = Math.max(first, duration - 0.8)
  return Array.from({ length: n }, (_, i) => Math.round((first + ((last - first) * i) / (n - 1)) * 100) / 100)
}

/** Contact sheets (JPEG, base64), four frames each: side by side for a vertical video, two by two for a wide one. */
export function contactSheets(file, m, kind) {
  const times = frameTimesFor(m.duration, frameCountFor(kind, m.duration))
  const wide = m.width > m.height
  const dir = mkdtempSync(join(tmpdir(), 'quality-'))
  try {
    const frames = []
    for (const [i, t] of times.entries()) {
      const jpg = join(dir, `f${String(i).padStart(2, '0')}.jpg`)
      execFileSync('ffmpeg', ['-v', 'error', '-y', '-ss', String(t), '-i', file, '-frames:v', '1', '-vf', wide ? 'scale=960:540:force_original_aspect_ratio=decrease,pad=960:540:(ow-iw)/2:(oh-ih)/2' : 'scale=480:854:force_original_aspect_ratio=decrease,pad=480:854:(ow-iw)/2:(oh-ih)/2', '-q:v', '3', jpg])
      frames.push(jpg)
    }
    const sheets = []
    for (let i = 0; i < frames.length; i += 4) {
      const four = frames.slice(i, i + 4)
      const out = join(dir, `s${i}.jpg`)
      const layout = wide ? ['0_0', 'w0_0', '0_h0', 'w0_h0'] : ['0_0', 'w0_0', 'w0+w1_0', 'w0+w1+w2_0']
      const inputs = four.flatMap((f) => ['-i', f])
      if (four.length === 1) execFileSync('ffmpeg', ['-v', 'error', '-y', ...inputs, '-q:v', '4', out])
      else execFileSync('ffmpeg', ['-v', 'error', '-y', ...inputs, '-filter_complex', `${four.map((_, k) => `[${k}:v]`).join('')}xstack=inputs=${four.length}:layout=${layout.slice(0, four.length).join('|')}:fill=black`, '-q:v', '4', out])
      sheets.push({ times: times.slice(i, i + 4), jpg: readFileSync(out).toString('base64') })
    }
    return sheets
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

/** Where the sound is cut for the transcript: at a pause nearest to every `step` seconds, so no word is broken. */
export function cutPoints(duration, pauses, step, quietest = () => null) {
  const cuts = [0]
  while (duration - cuts[cuts.length - 1] > step * 1.5) {
    const want = cuts[cuts.length - 1] + step
    const near = pauses.map(([a, b]) => (a + b) / 2).filter((t) => Math.abs(t - want) < step * 0.4).sort((x, y) => Math.abs(x - want) - Math.abs(y - want))[0]
    cuts.push(Math.round((near ?? quietest(want - step * 0.4, want + step * 0.4) ?? want) * 100) / 100)
  }
  return [...cuts, Math.round(duration * 100) / 100]
}

/**
 * quietest(from, to): the quietest moment of a stretch, which is a gap between two words even where a crowd or a bazaar leaves no
 * silence. 1 Jan 2027: clips from press scrums were cut at 5.0, 10.0, 15.0 s, in the middle of a word or a question.
 */
export function quietPoints(file) {
  const raw = spawnSync('ffmpeg', ['-v', 'error', '-i', file, '-vn', '-af', 'highpass=f=150,lowpass=f=3400', '-ac', '1', '-ar', '8000', '-f', 's16le', '-'], { maxBuffer: 256 * 1024 * 1024 }).stdout
  return quietestOf(raw?.length > 320 ? new Int16Array(raw.buffer, raw.byteOffset, raw.length >> 1) : new Int16Array(0), 8000)
}

/** As quietPoints, from the samples. Loudness over 0.12 s, every 0.02 s. */
export function quietestOf(pcm, rate) {
  const hop = Math.round(rate * 0.02)
  const e = []
  for (let i = 0; i + hop <= pcm.length; i += hop) {
    let sum = 0
    for (let j = i; j < i + hop; j++) sum += pcm[j] * pcm[j]
    e.push(sum / hop)
  }
  return (from, to) => {
    let best = null
    for (let i = Math.max(3, Math.ceil(from / 0.02)); i <= Math.min(e.length - 4, Math.floor(to / 0.02)); i++) {
      const loud = e[i - 3] + e[i - 2] + e[i - 1] + e[i] + e[i + 1] + e[i + 2]
      if (!best || loud < best.loud) best = { loud, t: i * 0.02 }
    }
    return best ? Math.round(best.t * 100) / 100 : null
  }
}

/**
 * The sound in short pieces ({ start, end, mp3 }): the transcript of each piece is right, and the piece says when it was said
 * (OpenAI's current speech-to-text gives no times). About `step` seconds each: 8, or 15 in a bulletin; [] when the file has no sound.
 * `quiet` (quietPoints of the file) finds a gap between two words where there is no pause; the check itself works without it.
 */
export function soundParts(file, m, step = m.duration > 200 ? 15 : 8, quiet = undefined) {
  if (!m.hasAudio) return []
  const log = String(spawnSync('ffmpeg', ['-hide_banner', '-nostats', '-i', file, '-vn', '-af', 'silencedetect=n=-30dB:d=0.18', '-f', 'null', '-'], { maxBuffer: 64 * 1024 * 1024 }).stderr ?? '')
  const pauses = pairs(log, /silence_start: (-?[\d.]+)/g, /silence_end: ([\d.]+)/g).filter((p) => p[1] !== null)
  const cuts = cutPoints(m.duration, pauses, step, quiet)
  const dir = mkdtempSync(join(tmpdir(), 'quality-'))
  try {
    return cuts.slice(0, -1).map((start, i) => {
      const mp3 = join(dir, `p${i}.mp3`)
      execFileSync('ffmpeg', ['-v', 'error', '-y', '-ss', String(start), '-t', String(Math.max(0.5, cuts[i + 1] - start)), '-i', file, '-vn', '-ac', '1', '-ar', '16000', '-b:a', m.duration > 200 ? '24k' : '40k', mp3])
      return { start, end: cuts[i + 1], mp3: readFileSync(mp3).toString('base64') }
    })
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

const say = (s) => {
  console.log(`[quality] ${s}`)
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `- quality check: ${s}\n`)
}

/** What one look at a video costs, in desks asked; a whole check is five (quality.ts). Callers keep their slot within a number of these. */
export const WHOLE_CHECK = 5

/** Desks asked by a look that finds something to mend and the look after it, at most: with fewer left, nothing is offered for repair, so a small fault never ends a slot. */
export const MEND_AND_LOOK = 7

/** The new title for a video that is held back only by what a title can mend, or ''. */
export function betterTitle(q) {
  return q?.repair === true && (q.reasons ?? []).length && q.reasons.every((r) => r.fix === 'title') ? (q.fixes?.title ?? '') : ''
}

const plainWords = (t) => String(t).normalize('NFC').replace(/[^\p{L}\p{M}\p{N}\s]/gu, ' ').split(/\s+/).filter(Boolean)

/**
 * The captions with the strips the language desk found wrong put right, or left out where the right words are not sure (2 Jan 2027:
 * before, one wrong word took every caption off). A strip on the screen is a piece of a caption segment, and the desk may copy it
 * with a small difference. Returns { segments, changed }; changed 0 = the strips were not found.
 */
export function mendCaptions(segments, wrong) {
  let out = (segments ?? []).map((s) => ({ ...s }))
  let changed = 0
  for (const w of wrong ?? []) {
    const want = plainWords(w.text)
    if (!want.length) continue
    let best = null
    for (const s of out) {
      const have = String(s.text).split(/\s+/).filter(Boolean)
      for (let i = 0; i + want.length <= have.length; i++) {
        const hit = want.filter((x, j) => plainWords(have[i + j]).join('') === x).length / want.length
        if (hit >= 0.6 && (!best || hit > best.hit)) best = { s, have, i, hit }
      }
    }
    if (!best) continue
    changed++
    if (w.right) best.s.text = [...best.have.slice(0, best.i), w.right, ...best.have.slice(best.i + want.length)].join(' ')
    else out = out.filter((s) => s !== best.s)
  }
  return { segments: out, changed }
}

/** See the top of the file. Never throws: a check that cannot run is a fail. */
export async function qualityGate(file, { heard: known, ...meta }) {
  let r
  let words = null
  try {
    const m = measure(file)
    const heard = Array.isArray(known) ? { segments: known } : await site('/api/video-check', { method: 'POST', body: JSON.stringify({ stage: 'listen', title: meta.title, parts: soundParts(file, m) }) })
    if (!Array.isArray(heard.segments)) throw new Error(heard.error ?? 'no transcript')
    words = heard.segments
    r = await site('/api/video-check', { method: 'POST', body: JSON.stringify({ stage: 'review', meta, measured: m, segments: heard.segments, sheets: contactSheets(file, m, meta.kind) }) })
    if (typeof r.pass !== 'boolean') throw new Error('no verdict')
  } catch (e) {
    r = { pass: false, error: true, reasons: [{ code: 'check-failed', what: `the check could not run: ${String(e.message ?? e).slice(0, 200)}` }], fixes: {} }
  }
  const pass = r.pass === true && typeof r.token === 'string'
  if (pass) passed.add(sha(file))
  const scores = r.desks ? ` (${Object.entries(r.desks).map(([k, v]) => `${k} ${v.pass ? 'ok' : 'STOP'} ${v.score}`).join(', ')})` : ''
  say(`${pass ? 'PASS' : 'FAIL'}${scores}, try ${meta.attempt ?? 1}: ${String(meta.title ?? '').slice(0, 90)}`)
  for (const x of r.reasons ?? []) say(`${x.code}: ${x.what}`)
  for (const x of pass ? (r.notes ?? []).slice(0, 6) : []) say(`noted, not a reason to stop it: ${x}`)
  return { pass, repair: !pass && r.repair === true, carry: r.carry ?? '', again: r.again ?? WHOLE_CHECK, asked: r.asked ?? WHOLE_CHECK, heard: words, error: r.error === true, stopped: r.stopped === true, reasons: r.reasons ?? [], fixes: r.fixes ?? {}, desks: r.desks ?? null, token: pass ? r.token : null }
}

/** The same picture with its sound brought to broadcast level (-16 LUFS, peak -1.5 dB). Returns the new file. */
export function fixLoudness(file, out) {
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', file, '-c:v', 'copy', '-af', 'loudnorm=I=-16:TP=-1.5:LRA=11', '-ar', '44100', '-c:a', 'aac', '-b:a', '128k', '-movflags', '+faststart', out])
  return out
}

/** Sound well outside broadcast level is put right before the check, in place: it costs nothing and saves a paid try. */
export function levelSound(file) {
  const { hasAudio, lufs } = measure(file)
  if (!hasAudio || lufs === null || (lufs >= -21 && lufs <= -11)) return false
  fixLoudness(file, `${file}.loud.mp4`)
  renameSync(`${file}.loud.mp4`, file)
  return true
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [file, metaFile, out] = process.argv.slice(2)
  const r = await qualityGate(file, JSON.parse(readFileSync(metaFile, 'utf8')))
  if (out) writeFileSync(out, JSON.stringify(r, null, 1))
  process.exit(r.pass ? 0 : QUALITY_EXIT)
}
