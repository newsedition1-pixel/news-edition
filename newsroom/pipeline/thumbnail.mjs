/**
 * The YouTube thumbnail of a news video: rendered from the Thumbnail composition (1280x720 JPEG) over a picture
 * of the story, and set on the uploaded video with the YouTube Data API (thumbnails.set).
 */
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'

const log = (...a) => console.log('[newsroom]', ...a)

/** The background: the first licensed photo, else a frame of the first licensed clip, else the story picture. */
function background(spec, photos = []) {
  const clips = spec.segments.flatMap((s) => s.clips ?? [])
  const photo = clips.find((c) => c.image)
  // An AI picture says so on the thumbnail too.
  if (photo) return { bg: photo.src, bgAi: photo.label === 'AI illustration' }
  const clip = clips.find((c) => !c.image)
  if (clip) {
    try {
      execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-ss', '1.5', '-i', `public/${clip.src}`, '-frames:v', '1', '-vf', 'scale=1280:-2', '-q:v', '3', 'public/thumb-bg.jpg'])
      if (existsSync('public/thumb-bg.jpg')) return { bg: 'thumb-bg.jpg' }
    } catch { /* no frame */ }
  }
  const image = spec.segments.map((s) => s.visual).find((v) => v?.kind === 'image') ?? photos.find((p) => p?.src)
  return image ? { bg: image.src, bgAi: !!image.ai } : {}
}

/** Renders out/thumb.jpg; returns its path or null. */
export function makeThumbnail(spec, { title, label, photos } = {}) {
  try {
    mkdirSync('out', { recursive: true })
    const props = { lang: spec.lang === 'en' ? 'en' : 'hi', title: (title || spec.topic).slice(0, 80), label: (label || spec.topic).slice(0, 32), ...background(spec, photos) }
    writeFileSync('out/thumb-props.json', JSON.stringify(props))
    execFileSync('npx', ['remotion', 'still', 'src/Root.tsx', 'Thumbnail', 'out/thumb.png', '--props=out/thumb-props.json', '--log=error'], { stdio: 'inherit' })
    // JPEG under YouTube's 2 MB limit.
    execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', 'out/thumb.png', '-q:v', '3', 'out/thumb.jpg'])
    if (statSync('out/thumb.jpg').size > 2_000_000) execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', 'out/thumb.png', '-q:v', '8', 'out/thumb.jpg'])
    log(`thumbnail: out/thumb.jpg (${props.bg ? `over ${props.bg}` : 'no picture'})`)
    if (process.env.NEWSROOM_STILLS === '1') {
      execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', 'out/thumb.png', '-vf', 'scale=-2:540', '-q:v', '6', 'out/thumb-small.jpg'])
      const parts = readFileSync('out/thumb-small.jpg').toString('base64').match(/.{1,6000}/g) ?? []
      parts.forEach((p, i) => console.log(`[still thumbnail ${i + 1}/${parts.length}] ${p}`))
    }
    return 'out/thumb.jpg'
  } catch (e) {
    log(`thumbnail failed: ${e.message}`)
    return null
  }
}

/** Sets the thumbnail of an uploaded YouTube video. Custom thumbnails need a verified channel. */
export async function setYouTubeThumbnail(videoId, file, token) {
  const res = await fetch(`https://www.googleapis.com/upload/youtube/v3/thumbnails/set?videoId=${encodeURIComponent(videoId)}&uploadType=media`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'image/jpeg' },
    body: readFileSync(file),
  })
  if (!res.ok) throw new Error(`${res.status}: ${(await res.text()).slice(0, 300)}`)
}
