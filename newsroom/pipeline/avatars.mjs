#!/usr/bin/env node
/**
 * Lists the HeyGen studio avatars this account can use (licensed, actor-recorded presenters) and saves their
 * preview pictures to out/avatars/, so a presenter can be picked for NEWSROOM_AVATAR_ID. Posts nothing.
 */
import { mkdirSync, writeFileSync, appendFileSync } from 'node:fs'

const HG = process.env.HEYGEN_API_KEY
if (!HG) throw new Error('HEYGEN_API_KEY is not set')
mkdirSync('out/avatars', { recursive: true })
const res = await fetch('https://api.heygen.com/v2/avatars', { headers: { 'X-Api-Key': HG } })
if (!res.ok) throw new Error(`HeyGen avatars ${res.status}: ${(await res.text()).slice(0, 300)}`)
const all = (await res.json()).data?.avatars ?? []
const want = (process.env.NEWSROOM_AVATAR_FILTER || 'female').toLowerCase()
const picked = all.filter((a) => !want || String(a.gender ?? '').toLowerCase() === want)
writeFileSync('out/avatars/avatars.json', JSON.stringify(picked.map(({ avatar_id, avatar_name, gender, preview_image_url, preview_video_url }) => ({ avatar_id, avatar_name, gender, preview_image_url, preview_video_url })), null, 2))
let saved = 0
for (const a of picked.slice(0, Number(process.env.NEWSROOM_AVATAR_LIMIT || 60))) {
  if (!a.preview_image_url) continue
  try {
    const img = await fetch(a.preview_image_url)
    if (!img.ok) continue
    writeFileSync(`out/avatars/${String(a.avatar_id).replace(/[^\w.-]/g, '_')}.jpg`, Buffer.from(await img.arrayBuffer()))
    saved++
  } catch { /* skip */ }
}
console.log(`[newsroom] ${all.length} avatars, ${picked.length} ${want || 'any'}, ${saved} previews saved`)
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${picked.length} ${want} avatars, ${saved} previews in the artifact\n`)
