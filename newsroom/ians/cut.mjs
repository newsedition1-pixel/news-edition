#!/usr/bin/env node
/**
 * Cuts an IANS clip to one stretch, in place, with soft edges in the sound (reel-post.yml; the stretch comes from ians/auto.mjs):
 *   node ians/cut.mjs out/ians-clip.mp4 5.20-38.64
 */
import { execFileSync } from 'node:child_process'
import { renameSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

/** "5.20-38.64" → { start, end }, or null when it is no stretch of at least 3 seconds. */
export function readStretch(text) {
  const m = String(text ?? '').match(/^(\d{1,3}\.\d{2})-(\d{1,3}\.\d{2})$/)
  return m && Number(m[2]) - Number(m[1]) >= 3 ? { start: Number(m[1]), end: Number(m[2]) } : null
}

export function cutClip(path, { start, end }) {
  const long = end - start
  const cut = `${path}.cut.mp4`
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-ss', start.toFixed(2), '-t', long.toFixed(2), '-i', path, '-af', `afade=t=in:d=0.05,afade=t=out:st=${Math.max(0, long - 0.08).toFixed(2)}:d=0.08`, '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '17', '-c:a', 'aac', '-b:a', '160k', '-ar', '44100', cut])
  renameSync(cut, path)
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const at = readStretch(process.argv[3])
  if (!at) { console.error(`not a stretch: ${process.argv[3]}`); process.exit(1) }
  cutClip(process.argv[2], at)
  console.log(`clip cut to ${process.argv[3]} s`)
}
