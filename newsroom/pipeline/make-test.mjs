#!/usr/bin/env node
/**
 * NewsEdition newsroom: test run. Makes ONE video and its Short from a spec file, and posts NOTHING.
 *
 *   node pipeline/make-test.mjs specs/test-hi-canada-cepa.json
 */
import { readFileSync } from 'node:fs'
import { produce } from './produce.mjs'

const [specPath] = process.argv.slice(2)
if (!specPath) throw new Error('usage: make-test.mjs <spec.json>')
const spec = JSON.parse(readFileSync(specPath, 'utf8'))
await produce(spec, { outDir: 'out', tag: 'news' })
console.log('[newsroom] done: out/news-long.mp4, out/news-short.mp4 (nothing was posted)')
