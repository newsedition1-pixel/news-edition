/**
 * YouTube graphic-visuals filter, workflow side (31 Dec 2026; owner, after a Community Guidelines warning for "Violent or graphic
 * content": "Theek hai, filter lagao"). Called by uploadToYouTube before every upload: a few frames of the video, spread evenly
 * through it, go with the title and text to the site's /api/reel-post/graphic-check, where a vision model looks for blood,
 * injured people, dead bodies and clear physical violence. Graphic, unsure, or no answer: the upload is skipped (the caller still
 * posts the item on Facebook, Instagram and X). Repository variable YT_GRAPHIC_FILTER=off turns the check off.
 * Plain Node; needs ffmpeg and ffprobe, which every uploading workflow installs.
 */
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { site } from './site.mjs'

/** Words that make the check look at more frames (they never block a video by themselves). Kept in step with graphicPure.ts. */
const HINT = /(खून|ख़ून|लहूलुहान|शव|लाश|मृतक|घायल|जख्मी|ज़ख़्मी|पिटाई|पीटा|मारपीट|मार-पीट|लाठीचार्ज|लाठी चार्ज|हत्या|गोली|फायरिंग|चाकू|हमला|हादसा|दुर्घटना|विस्फोट|धमाका|blood|injured|dead|body|killed|murder|lathi|beaten|attack|accident|blast)/i

/** An error that means "kept off YouTube on purpose", so callers can log it as skipped, not failed. */
export class GraphicSkip extends Error {
  constructor(reason) {
    super(`kept off YouTube (graphic-visuals filter): ${reason}`)
    this.graphicSkip = true
  }
}

export const graphicFilterOn = (env = process.env) => String(env.YT_GRAPHIC_FILTER ?? '').trim().toLowerCase() !== 'off'

/** How many frames to look at: 6, or 8 for a long video or a text that hints at violence. */
export function frameCount(durationSec, text) {
  return durationSec > 60 || HINT.test(String(text ?? '')) ? 8 : 6
}

/** Times (seconds) of n frames spread evenly through the video, away from the very first and last moments. */
export function frameTimes(durationSec, n) {
  const d = Math.max(0.5, Number(durationSec) || 0)
  return Array.from({ length: n }, (_, i) => Math.round(((i + 0.5) / n) * d * 100) / 100)
}

/** n JPEG frames of the video, about 512 px on the long side, as base64 strings. */
export function sampleFrames(file, text = '') {
  const probe = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'json', file]).toString())
  const dur = Number(probe.format?.duration ?? 0)
  const dir = mkdtempSync(join(tmpdir(), 'ytframes-'))
  try {
    const out = []
    for (const [i, t] of frameTimes(dur, frameCount(dur, text)).entries()) {
      const jpg = join(dir, `f${i}.jpg`)
      try {
        execFileSync('ffmpeg', ['-v', 'error', '-y', '-ss', String(t), '-i', file, '-frames:v', '1', '-vf', "scale='if(gt(iw,ih),512,-2)':'if(gt(iw,ih),-2,512)'", '-q:v', '5', jpg])
        out.push(readFileSync(jpg).toString('base64'))
      } catch { /* a frame that cannot be read is left out */ }
    }
    return out
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

/**
 * Throws GraphicSkip when the video must not go to YouTube; returns quietly when it may (or the filter is off).
 * source names the path for the Admin log (ians, ians-package, newsroom, reel…).
 */
export async function youtubeGraphicGate(file, { title = '', description = '', source = '' } = {}, env = process.env) {
  if (!graphicFilterOn(env)) return
  const text = `${title}\n${description}`
  let frames
  try {
    frames = sampleFrames(file, text)
  } catch (e) {
    throw new GraphicSkip(`frames not read (${String(e.message ?? e).slice(0, 100)})`)
  }
  if (!frames.length) throw new GraphicSkip('no frames could be read')
  let r
  try {
    r = await site('/api/reel-post/graphic-check', { method: 'POST', body: JSON.stringify({ title, text: description.slice(0, 2000), source, frames }) })
  } catch (e) {
    throw new GraphicSkip(`check could not run (${String(e.message ?? e).slice(0, 120)})`)
  }
  if (r.youtube !== true) throw new GraphicSkip(`${r.verdict ?? 'no verdict'}: ${r.reason ?? ''}`.trim())
  console.log(`graphic check: clear (${frames.length} frames)`)
}
