/**
 * The story copy of an agency Reel or package (owner 1 Jan 2027, src/lib/social/stories.ts). Instagram and Facebook lay the account's
 * picture and name over the top of a story, right where these Reels carry the NewsEdition wordmark (ians/ians_reel.py: x 60, y 70 on
 * the plain headline band), so the two would print over each other. The copy has the wordmark smoothed out of the band; the account's
 * name stands there instead. Nothing else changes: same pictures, sound, captions and length, so the quality check's pass still holds.
 * The file follows both platforms' rules: H.264, closed 2-second groups, 30 frames a second, 48 kHz stereo AAC, moov first.
 */
import { spawnSync } from 'node:child_process'

export const STORY_MAX = 59.5
export const WORDMARK = { x: 40, y: 60, w: 420, h: 80 }

/** Only Reels drawn by ians_reel.py have the wordmark there; the others go out as they are. */
export const needsStoryCopy = (slug, seconds) => /^ians-/.test(slug) && seconds >= 3 && seconds <= STORY_MAX

export function storyArgs(input, output) {
  const { x, y, w, h } = WORDMARK
  return [
    '-v', 'error', '-y', '-i', input, '-vf', `delogo=x=${x}:y=${y}:w=${w}:h=${h},fps=30`,
    '-c:v', 'libx264', '-preset', 'fast', '-crf', '20', '-maxrate', '8M', '-bufsize', '16M', '-pix_fmt', 'yuv420p', '-g', '60', '-keyint_min', '60', '-sc_threshold', '0',
    '-c:a', 'aac', '-b:a', '160k', '-ar', '48000', '-ac', '2', '-movflags', '+faststart', output,
  ]
}

/** The copy's path, or null when the Reel itself is to be used. */
export function storyCopy(input, output, { slug, seconds }) {
  if (!needsStoryCopy(slug, seconds)) return null
  const r = spawnSync('ffmpeg', storyArgs(input, output))
  if (r.status !== 0) {
    console.log(`story copy not made, the Reel itself is used: ${String(r.stderr ?? '').slice(-200)}`)
    return null
  }
  return output
}
