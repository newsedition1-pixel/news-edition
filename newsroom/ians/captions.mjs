#!/usr/bin/env node
/**
 * Hindi captions for an IANS clip (30 Dec 2026 growth plan, owner "haan krdo"): the clip's sound as a small MP3 goes to the
 * site's /api/reel-post/transcribe (OpenAI speech-to-text, about $0.006 a minute), and the timed words are written as JSON
 * for ians_reel.py --captions. Never fails the run: with no captions the Reel simply goes out without them.
 *
 *   node ians/captions.mjs clip.mp4 out/captions.json [seconds]   (seconds: only the clip's first part, 180 at most)
 */
import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import { site } from '../pipeline/site.mjs'

const [clip, out, most] = process.argv.slice(2)
const SECONDS = String(Math.min(180, Math.max(5, Math.round(Number(most)) || 180)))
writeFileSync(out, '[]')
try {
  // Mono 48 kbit/s, first 180 s: about 1 MB at most, well inside the site's limit.
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-t', SECONDS, '-i', clip, '-vn', '-ac', '1', '-ar', '16000', '-b:a', '48k', 'out/captions-audio.mp3'])
  const audio = readFileSync('out/captions-audio.mp3').toString('base64')
  const r = await site('/api/reel-post/transcribe', { method: 'POST', body: JSON.stringify({ audio }) })
  const segments = Array.isArray(r.segments) ? r.segments : []
  writeFileSync(out, JSON.stringify(segments))
  console.log(r.skip ? `captions: none (${r.skip})` : `captions: ${segments.length} segments`)
} catch (e) {
  console.log(`captions: none (${String(e.message ?? e).slice(0, 160)})`)
}
