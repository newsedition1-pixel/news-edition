#!/usr/bin/env node
/**
 * NewsEdition newsroom: test run. Makes ONE video and its Short from a spec file, and posts NOTHING.
 *
 *   node pipeline/make-test.mjs specs/test-hi-canada-cepa.json
 */
import { readFileSync } from 'node:fs'
import { produce } from './produce.mjs'
import { addClips } from './pexels.mjs'
import { addPibPhotos, pibPhotos } from './pib.mjs'
import { addAiScenes } from './aiscenes.mjs'

const [specPath] = process.argv.slice(2)
if (!specPath) throw new Error('usage: make-test.mjs <spec.json>')
const spec = JSON.parse(readFileSync(specPath, 'utf8'))
// The same additions a daily run makes: licensed clips (with PEXELS_API_KEY), today's date, the studio
// presenter centred for the vertical Short.
spec.look = 'bulletin'
await addClips(spec)
// PIB photos only when a current release tells this sample's story; AI scenes only when they are switched on.
addPibPhotos(spec, await pibPhotos([spec.title, spec.topic], spec.lang === 'hi' ? 'hi' : 'en'))
await addAiScenes(spec, { topic: spec.topic, sensitiveText: [spec.title] })
spec.dateLine = new Date(Date.now() + 330 * 60_000).toLocaleDateString(spec.lang === 'hi' ? 'hi-IN' : 'en-IN', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })
if ((process.env.NEWSROOM_AVATAR_ID || '').trim()) spec.anchorFocusX = Number(process.env.NEWSROOM_ANCHOR_FOCUS || 0.5)
await produce(spec, { outDir: 'out', tag: 'news' })
console.log('[newsroom] done: out/news-long.mp4, out/news-short.mp4 (nothing was posted)')
