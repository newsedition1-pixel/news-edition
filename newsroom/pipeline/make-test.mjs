#!/usr/bin/env node
/**
 * NewsEdition newsroom: test run. Makes ONE video and its Short from a spec file, and posts NOTHING.
 *
 *   node pipeline/make-test.mjs specs/test-hi-canada-cepa.json
 */
import { readFileSync } from 'node:fs'
import { produce } from './produce.mjs'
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
console.log('[newsroom] done: out/news-long.mp4, out/news-short.mp4 (nothing was posted)')
