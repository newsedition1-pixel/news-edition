#!/usr/bin/env node
/**
 * Lists HeyGen's preset studio avatar looks (licensed, actor-recorded presenters) and saves their preview pictures
 * to out/avatars/, so a presenter can be picked for NEWSROOM_AVATAR_ID (a look id). Posts nothing.
 */
import { mkdirSync, writeFileSync, appendFileSync } from 'node:fs'

const HG = process.env.HEYGEN_API_KEY
if (!HG) throw new Error('HEYGEN_API_KEY is not set')
mkdirSync('out/avatars', { recursive: true })
const looks = []
let token = ''
for (let page = 0; page < 30; page++) {
  const q = new URLSearchParams({ avatar_type: 'studio_avatar', ownership: 'public', limit: '50', ...(token ? { token } : {}) })
  const res = await fetch(`https://api.heygen.com/v3/avatars/looks?${q}`, { headers: { 'X-Api-Key': HG } })
  if (!res.ok) throw new Error(`HeyGen looks ${res.status}: ${(await res.text()).slice(0, 300)}`)
  const j = await res.json()
  looks.push(...(j.data ?? []))
  if (!j.has_more || !j.next_token) break
  token = j.next_token
}
const want = (process.env.NEWSROOM_AVATAR_FILTER || 'female').toLowerCase()
const picked = looks.filter((a) => !want || String(a.gender ?? '').toLowerCase() === want)
writeFileSync('out/avatars/looks.json', JSON.stringify(picked.map(({ id, name, group_id, gender, tags, preview_image_url, preview_video_url, supported_api_engines, preferred_orientation }) => ({ id, name, group_id, gender, tags, preview_image_url, preview_video_url, supported_api_engines, preferred_orientation })), null, 2))
let saved = 0
for (const a of picked.slice(0, Number(process.env.NEWSROOM_AVATAR_LIMIT || 120))) {
  if (!a.preview_image_url) continue
  try {
    const img = await fetch(a.preview_image_url, { signal: AbortSignal.timeout(15_000) })
    if (!img.ok) continue
    writeFileSync(`out/avatars/${String(a.id).replace(/[^\w.-]/g, '_')}.jpg`, Buffer.from(await img.arrayBuffer()))
    saved++
  } catch { /* skip */ }
}
for (const a of picked) console.log(`[look] ${a.id} | ${a.name} | ${(a.tags ?? []).join(',')} | ${a.preferred_orientation ?? ''} | ${(a.supported_api_engines ?? []).join(',')} | ${a.preview_image_url ?? ''}`)
console.log(`[newsroom] ${looks.length} studio looks, ${picked.length} ${want || 'any'}, ${saved} previews saved`)
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${picked.length} ${want} studio looks, ${saved} previews in the artifact\n`)
