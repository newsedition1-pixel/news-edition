/**
 * AI illustration scenes for the news parts, made with Google's Gemini Omni Flash video model.
 *
 * Off unless NEWSROOM_AI_SCENES is 1 or 2 (scenes per video) and the GEMINI_API_KEY secret is set. Each scene
 * costs the owner money on Google's bill (about $1 for a 10-second 720p scene), so the count stays small.
 * Every scene is labelled "AI illustration" on screen and in the description; it never shows real, named or
 * recognisable people, logos or text, and stories about crime, deaths, accidents or victims get no AI scene.
 */
import { execFileSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'

const log = (...a) => console.log('[newsroom]', ...a)
const MODEL = process.env.NEWSROOM_AI_MODEL || 'gemini-omni-1.1-flash'
const API = 'https://generativelanguage.googleapis.com/v1beta'

/** How many AI scenes a video gets: 0 (off), 1 or 2. */
export const aiSceneCount = () => (process.env.GEMINI_API_KEY ? Math.max(0, Math.min(2, Number(process.env.NEWSROOM_AI_SCENES || 0) || 0)) : 0)

// Words that mark a sensitive story (crime, death, accident, victims): such stories get no AI scene, so nothing
// made up is ever shown as if it were the event.
const SENSITIVE = /\b(kill|killed|killing|murder|dead|death|deaths|died|dies|die|body|bodies|accident|crash|rape|assault|abuse|suicide|attack|attacked|blast|explosion|terror|terrorist|shooting|shot|stabbed|victim|victims|injured|riot|violence|war|bomb|hostage|kidnap|kidnapped|fire|flood|earthquake|stampede|collapse)\b|मौत|मृत्यु|मृत|हत्या|दुर्घटना|हादसा|बलात्कार|दुष्कर्म|आत्महत्या|हमला|हमले|धमाका|विस्फोट|आतंक|गोली|घायल|पीड़ित|शव|लाश|दंगा|हिंसा|युद्ध|बम|अपहरण|आग|बाढ़|भूकंप|भगदड़|ढह/i

export const sensitiveStory = (...texts) => SENSITIVE.test(texts.filter(Boolean).join(' '))

/** The scene prompt: a generic, photorealistic illustration of the part's search terms, nothing identifiable. */
export function scenePrompt(terms, topic = '') {
  const what = terms.filter(Boolean).slice(0, 3).join(', ')
  return [
    `A short photorealistic establishing shot for a TV news report${topic ? ` about ${topic}` : ''}, showing: ${what}.`,
    'Calm, slow camera movement, natural daylight, documentary style, 16:9.',
    'Generic scene only: no recognisable or real people, no faces in close-up, no politicians, no celebrities,',
    'no text, captions, logos, flags with writing, brand names or watermarks, no violence, no injuries, no weapons.',
    'Audio: quiet ambient sound only, no speech, no music.',
  ].join(' ')
}

function seconds(file) {
  try {
    return Number(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file]).toString().trim()) || 0
  } catch { return 0 }
}

/** Makes one scene; returns { src (path under public/), duration } or null. */
export async function makeScene(prompt, file) {
  const res = await fetch(`${API}/interactions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': process.env.GEMINI_API_KEY },
    body: JSON.stringify({ model: MODEL, input: prompt, response_format: { type: 'video', aspect_ratio: '16:9', resolution: '720p' } }),
    signal: AbortSignal.timeout(600_000),
  })
  const text = await res.text()
  if (!res.ok) {
    log(`AI scene: Gemini answered ${res.status}: ${text.slice(0, 300)}`)
    return null
  }
  const body = JSON.parse(text)
  const video = (body.steps ?? []).filter((s) => s.type === 'model_output').flatMap((s) => s.content ?? []).find((c) => c.type === 'video')
  if (!video) {
    log(`AI scene: no video in the answer (status ${body.status ?? '?'})`)
    return null
  }
  let bytes
  if (video.data) bytes = Buffer.from(video.data, 'base64')
  else if (video.uri) {
    const dl = await fetch(video.uri.includes('alt=media') ? video.uri : `${video.uri}${video.uri.includes('?') ? '&' : '?'}alt=media`, { headers: { 'x-goog-api-key': process.env.GEMINI_API_KEY }, signal: AbortSignal.timeout(300_000) })
    if (!dl.ok) { log(`AI scene: download failed ${dl.status}`); return null }
    bytes = Buffer.from(await dl.arrayBuffer())
  } else return null
  writeFileSync(file, bytes)
  const duration = seconds(file)
  return duration > 1 ? { src: file.replace(/^public\//, ''), duration } : null
}

/**
 * Adds up to aiSceneCount() AI scenes to the first news parts, each as the part's first clip, labelled
 * "AI illustration". Returns the line for the descriptions, or '' when none was made.
 */
export async function addAiScenes(spec, { topic = '', sensitiveText = [] } = {}) {
  const count = aiSceneCount()
  if (!count) {
    if (Number(process.env.NEWSROOM_AI_SCENES || 0) > 0) log('AI scenes are on but GEMINI_API_KEY is not set: no AI scene')
    return ''
  }
  if (sensitiveStory(topic, ...sensitiveText)) {
    log('AI scenes: sensitive story (crime, death, accident or victims), so no AI scene')
    return ''
  }
  mkdirSync('public/ai', { recursive: true })
  const parts = spec.segments.filter((s) => s.role === 'vo')
  let made = 0
  // The second news part onwards, so the story opens on real material; the first part only when it is the only one.
  for (const s of (parts.length > 1 ? parts.slice(1) : parts)) {
    if (made >= count) break
    const terms = s.broll ?? []
    if (!terms.length) continue
    const scene = await makeScene(scenePrompt(terms, topic), `public/ai/${s.id}.mp4`)
    log(`AI scene ${s.id}: ${scene ? `${scene.duration.toFixed(1)} s` : 'failed'} ("${terms.join('", "')}")`)
    if (!scene) continue
    s.clips = [{ src: scene.src, duration: scene.duration, label: 'AI illustration' }, ...(s.clips ?? [])]
    made++
  }
  return made ? `Some scenes are AI illustrations made with Google Gemini, not real footage of the event.` : ''
}
