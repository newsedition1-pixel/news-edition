#!/usr/bin/env node
/**
 * Hindi captions for an IANS clip (30 Dec 2026 growth plan, owner "haan krdo"): the clip's sound goes to the site's
 * /api/reel-post/transcribe in short pieces cut at the speaker's pauses (OpenAI gpt-transcribe, $0.0045 a minute; the older
 * whisper-1 wrote garbled Hindi and is shut down on 26 Feb 2027), and the words of each piece are written with its times as
 * JSON for ians_reel.py --captions. Never fails the run: with no captions the Reel simply goes out without them.
 *
 * out/captions.json.all holds every word heard, also when too little is said for captions: ians/package.mjs cuts the clip by it.
 * It holds null when the clip could not be listened to.
 *
 *   node ians/captions.mjs clip.mp4 out/captions.json ["headline, for the spelling of names"] [seconds: only the clip's first part, 180 at most]
 */
import { writeFileSync } from 'node:fs'
import { measure, quietPoints, soundParts } from '../pipeline/quality.mjs'
import { site } from '../pipeline/site.mjs'

const [clip, out, title = '', most] = process.argv.slice(2)
const SECONDS = Math.min(180, Math.max(5, Math.round(Number(most)) || 180))
writeFileSync(out, '[]')
writeFileSync(`${out}.all`, 'null')
try {
  const m = measure(clip)
  if (!m.hasAudio) writeFileSync(`${out}.all`, '[]')
  // The first 180 seconds, as long as a Reel gets, or the part the caller pays for.
  const heard = Math.min(m.duration, SECONDS)
  const parts = soundParts(clip, { ...m, duration: heard }, 5, quietPoints(clip))
  const r = await site('/api/reel-post/transcribe', { method: 'POST', body: JSON.stringify({ parts, title }) })
  const all = Array.isArray(r.segments) ? r.segments : []
  if (Array.isArray(r.segments)) writeFileSync(`${out}.all`, JSON.stringify(all))
  // Scenery, a celebrity at an airport, a fire: a few shouted words are no speech, and captions of them are noise on the screen.
  const said = all.reduce((n, s) => n + String(s.text).split(/\s+/).filter(Boolean).length, 0)
  const segments = said >= 12 && said / heard >= 1 ? all : []
  if (all.length && !segments.length) console.log(`captions: left out, only ${said} words in ${heard.toFixed(0)} s`)
  writeFileSync(out, JSON.stringify(segments))
  console.log(r.skip ? `captions: none (${r.skip})` : `captions: ${segments.length} segments`)
} catch (e) {
  console.log(`captions: none (${String(e.message ?? e).slice(0, 160)})`)
}
