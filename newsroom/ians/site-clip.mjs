#!/usr/bin/env node
/**
 * The IANS clip on the website (owner 31 Dec 2026: "clip ki file website me daal sakte ho"; src/lib/ians/clipQueue.ts). Runs in
 * reel-post.yml after an IANS statement Reel went out. Puts in the site's Blob store:
 *   - a small web copy of the Reel (540x960 H.264, about 1 Mbit/s, starts playing before it has fully loaded),
 *   - its poster (a frame of the Reel, with the NewsEdition look and the Hindi headline),
 *   - a clean frame of the clip itself, for the article's cover,
 * and tells the site (/api/ians/clip, stage "ready") with the Hindi words spoken (from the captions step) and the YouTube id.
 * A clip the YouTube graphic-visuals filter kept off YouTube is never sent; when that check did not run (the Short was already on
 * the channel, YouTube not reached), it is run here first. No agency credit anywhere (owner 30 Dec 2026).
 * Repository variable IANS_SITE_ARTICLES=off skips this step. Never fails the run: the Reel has already gone out.
 */
import { execFileSync } from 'node:child_process'
import { appendFileSync, existsSync, readFileSync, statSync } from 'node:fs'
import { put } from '@vercel/blob/client'
import { site } from '../pipeline/site.mjs'
import { youtubeGraphicGate } from '../pipeline/graphic.mjs'

const lines = []
const log = (s) => { console.log(s); lines.push(s) }
const summary = () => { if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `### Website clip\n\n${lines.map((l) => `- ${l}`).join('\n')}\n`) }
const ff = (args) => execFileSync('ffmpeg', ['-v', 'error', '-y', ...args], { stdio: ['ignore', 'inherit', 'inherit'] })

function duration(file) {
  const p = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'json', file]).toString())
  return Number(p.format?.duration ?? 0)
}

async function upload(path, file, contentType) {
  const { token } = await site('/api/reel-post/upload-token', { method: 'POST', body: JSON.stringify({ pathname: path }) })
  return (await put(path, readFileSync(file), { access: 'public', token, contentType })).url
}

/** The spoken Hindi words from the captions step, one line. */
function transcript() {
  try {
    const segs = JSON.parse(readFileSync('out/captions.json', 'utf8'))
    return Array.isArray(segs) ? segs.map((s) => String(s.text ?? '').trim()).filter(Boolean).join(' ').slice(0, 6000) : ''
  } catch { return '' }
}

async function main() {
  if (!existsSync('out/site-clip.json') || !existsSync('out/reel.mp4')) return log('no Reel from this run, nothing to put on the site')
  const info = JSON.parse(readFileSync('out/site-clip.json', 'utf8'))
  if (info.graphic === 'skip') return log('kept off YouTube by the graphic-visuals filter, so kept off the website too')
  if (info.graphic === 'not-run') {
    try {
      await youtubeGraphicGate('out/reel.mp4', { title: info.title, source: 'website' })
    } catch (e) {
      if (e.graphicSkip) return log(`not put on the website: ${e.message}`)
      throw e
    }
  }

  ff(['-i', 'out/reel.mp4', '-vf', 'scale=540:960', '-c:v', 'libx264', '-preset', 'medium', '-crf', '28', '-maxrate', '1000k', '-bufsize', '2000k', '-profile:v', 'main', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '96k', '-movflags', '+faststart', 'out/web.mp4'])
  const dur = duration('out/web.mp4')
  ff(['-ss', String(Math.min(2.5, Math.max(0, dur / 3))), '-i', 'out/reel.mp4', '-frames:v', '1', '-vf', 'scale=540:960', '-q:v', '4', 'out/web-poster.jpg'])
  // A clean frame of the clip (no headline band) for the cover; the site pads it to 16:9 and adds the logo.
  let frameFile = null
  if (existsSync('out/ians-clip.mp4')) {
    try {
      const raw = duration('out/ians-clip.mp4')
      ff(['-ss', String(Math.max(0.5, raw * 0.35)), '-i', 'out/ians-clip.mp4', '-frames:v', '1', '-vf', "scale='if(gt(iw,ih),min(1600,iw),-2)':'if(gt(iw,ih),-2,min(1280,ih))'", '-q:v', '3', 'out/web-frame.jpg'])
      frameFile = 'out/web-frame.jpg'
    } catch (e) { log(`frame: not made (${String(e.message ?? e).slice(0, 100)})`) }
  }
  log(`web copy: ${dur.toFixed(1)} s, ${statSync('out/web.mp4').size} bytes`)

  const day = new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 10)
  const base = `reels/${day}/${info.slug.slice(0, 75).replace(/-+$/, '')}`
  const video = await upload(`${base}-web.mp4`, 'out/web.mp4', 'video/mp4')
  const poster = await upload(`${base}-web-cover.jpg`, 'out/web-poster.jpg', 'image/jpeg')
  const frame = frameFile ? await upload(`${base}-frame-cover.jpg`, frameFile, 'image/jpeg') : ''
  log(`video: ${video}`)

  const r = await site('/api/ians/clip', {
    method: 'POST',
    body: JSON.stringify({ stage: 'ready', slug: info.slug, title: info.title, video, poster, frame, transcript: transcript(), youtubeId: info.youtubeId || '', duration: Math.round(dur * 10) / 10, width: 540, height: 960 }),
  })
  log(`site article queue: ${r.skip ?? r.status ?? 'ok'}${r.queued !== undefined ? ` (${r.queued} clip(s) waiting)` : ''}`)
}

main().then(summary).catch((e) => { log(`website clip failed: ${String(e.message ?? e).slice(0, 200)}`); summary() })
