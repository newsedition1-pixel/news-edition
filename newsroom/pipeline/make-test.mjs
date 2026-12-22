#!/usr/bin/env node
/**
 * NewsEdition newsroom: test run. Makes ONE video and its Short from a spec file, and posts NOTHING.
 *
 *   node pipeline/make-test.mjs specs/test-hi-canada-cepa.json
 */
import { readFileSync } from 'node:fs'
import { produce, renderClip } from './produce.mjs'
import { addClips } from './pexels.mjs'
import { toVoiceBulletin } from './bulletin.mjs'
import { makeThumbnail } from './thumbnail.mjs'

const [specPath] = process.argv.slice(2)
if (!specPath) throw new Error('usage: make-test.mjs <spec.json>')
const spec = JSON.parse(readFileSync(specPath, 'utf8'))
// The same additions a daily run makes: licensed clips (with PEXELS_API_KEY), today's date, the studio
// presenter centred for the vertical Short.
spec.look = 'bulletin'
if (process.env.NEWSROOM_ANCHOR !== 'on') toVoiceBulletin(spec)
await addClips(spec)
spec.dateLine = new Date(Date.now() + 330 * 60_000).toLocaleDateString(spec.lang === 'hi' ? 'hi-IN' : 'en-IN', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })
if ((process.env.NEWSROOM_AVATAR_ID || '').trim()) spec.anchorFocusX = Number(process.env.NEWSROOM_ANCHOR_FOCUS || 0.5)
const made = await produce(spec, { outDir: 'out', tag: 'news' })
makeThumbnail(made.spec, { title: made.spec.segments.find((s) => s.visual?.kind === 'headline')?.visual.title })
// A Short cut the way the daily run cuts it: the first two parts, the hook drawn over the first seconds.
const hookText = spec.hook?.text || made.spec.segments.find((s) => s.visual?.kind === 'headline')?.visual.title || made.spec.topic
renderClip({ ...made.spec, hook: { text: hookText, seconds: 2.6 }, segments: made.spec.segments.slice(0, 2) }, 'out/news-short-1.mp4')
console.log('[newsroom] done: out/news-long.mp4, out/news-short.mp4, out/news-short-1.mp4 (nothing was posted)')
