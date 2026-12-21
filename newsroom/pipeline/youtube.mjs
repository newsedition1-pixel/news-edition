/**
 * YouTube upload for the AI newsroom (YouTube Data API v3, resumable upload).
 * Access: normally a one-hour token from the site (/api/newsroom/youtube-token, after the owner connected the
 * channel once at /api/newsroom/youtube). GitHub secrets YOUTUBE_CLIENT_ID, YOUTUBE_CLIENT_SECRET and
 * YOUTUBE_REFRESH_TOKEN also work, if set.
 * Every upload is declared as containing realistic AI-generated content (status.containsSyntheticMedia), because
 * the anchor is an AI presenter.
 */
import { readFileSync, statSync } from 'node:fs'

export function youtubeConfigured(env = process.env) {
  return !!(env.YOUTUBE_CLIENT_ID && env.YOUTUBE_CLIENT_SECRET && env.YOUTUBE_REFRESH_TOKEN)
}

export async function accessToken(env = process.env) {
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: env.YOUTUBE_CLIENT_ID,
      client_secret: env.YOUTUBE_CLIENT_SECRET,
      refresh_token: env.YOUTUBE_REFRESH_TOKEN,
      grant_type: 'refresh_token',
    }),
  })
  const j = await res.json().catch(() => ({}))
  if (!res.ok || !j.access_token) throw new Error(`YouTube sign-in failed (${res.status}): ${j.error_description ?? j.error ?? 'no token'}`)
  return j.access_token
}

/**
 * Uploads one MP4 and returns its video id.
 * privacy: 'private' | 'unlisted' | 'public'. Note: until Google audits the API project, YouTube keeps
 * every API upload private, whatever is asked here.
 */
export async function uploadToYouTube(file, { title, description, tags = [], lang, privacy = 'private', token: given }, env = process.env) {
  const token = given ?? (await accessToken(env))
  const size = statSync(file).size
  const meta = {
    snippet: {
      title: title.slice(0, 100),
      description: description.slice(0, 4900),
      tags: tags.slice(0, 15),
      categoryId: '25', // News & Politics
      defaultLanguage: lang,
      defaultAudioLanguage: lang,
    },
    status: { privacyStatus: privacy, selfDeclaredMadeForKids: false, containsSyntheticMedia: true, embeddable: true },
  }
  const start = await fetch('https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json; charset=UTF-8',
      'X-Upload-Content-Type': 'video/mp4',
      'X-Upload-Content-Length': String(size),
    },
    body: JSON.stringify(meta),
  })
  const location = start.headers.get('location')
  if (!start.ok || !location) throw new Error(`YouTube upload could not start (${start.status}): ${(await start.text()).slice(0, 300)}`)
  const put = await fetch(location, {
    method: 'PUT',
    headers: { 'Content-Type': 'video/mp4', 'Content-Length': String(size) },
    body: readFileSync(file),
  })
  const j = await put.json().catch(() => ({}))
  if (!put.ok || !j.id) throw new Error(`YouTube upload failed (${put.status}): ${JSON.stringify(j.error ?? j).slice(0, 300)}`)
  return { id: j.id, privacy: j.status?.privacyStatus ?? privacy }
}
