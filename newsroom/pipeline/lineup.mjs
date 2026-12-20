#!/usr/bin/env node
/**
 * Contact sheets of HeyGen studio presenters for picking the news anchor: their own preview pictures, 12 to a
 * sheet, numbered. The sheets are printed to the run log as small JPEGs (see printStills) and kept in out/lineup/.
 * NEWSROOM_LINEUP: comma-separated look ids, or empty for the news-style shortlist below. Posts nothing.
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { printStills } from './produce.mjs'

const HG = process.env.HEYGEN_API_KEY
if (!HG) throw new Error('HEYGEN_API_KEY is not set')

// Landscape studio looks in business dress (blazer, suit or office), from the public HeyGen library.
const SHORTLIST = [
  'Seema_Business_Front_public', 'Seema_Business_Sitting_Side_public', 'Kavya_standing_indoor_front', 'Nour_public_1',
  'Klara_public_6', 'Klara_public_2', 'Klara_public_4', 'Freja_public_1', 'Freja_public_3', 'Freja_public_6',
  'Diora_public_1', 'Diora_public_2', 'Saskia_public_1', 'Saskia_public_5', 'Tahlia_public_4', 'Tahlia_public_1',
  'Emery_public_1', 'Zosia_public_2', 'Sloane_public_5', 'Caroline_Business_Sitting_Front_public',
  'Annie_Office_Sitting_Front_public', 'Imelda_Business_Front_public', 'Judy_Business_Front_public',
  'Carlotta_Business_Front_public', 'Ann_Business_Front_public', 'Connie_Business_Front_public',
  'Bahar_Business_Sitting_Front_public', 'Imelda_Business_Sitting_Front_public', 'Caroline_Business_Standing_Front_public',
  'Annie_Office_Standing_Front_public', 'Connie_Suit_Front_public', 'Ann_Business_Sitting_public',
]
const ids = (process.env.NEWSROOM_LINEUP || '').split(',').map((s) => s.trim()).filter(Boolean)
const wanted = ids.length ? ids : SHORTLIST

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
const byId = new Map(looks.map((l) => [l.id, l]))
const picked = wanted.map((id) => byId.get(id)).filter((l) => l?.preview_image_url)
mkdirSync('out/lineup', { recursive: true })
const numbered = picked.map((l, i) => ({ n: i + 1, id: l.id, name: l.name, img: l.preview_image_url }))
writeFileSync('out/lineup/looks.json', JSON.stringify(numbered, null, 2))
for (const l of numbered) console.log(`[lineup] ${l.n} = ${l.id} (${l.name})`)
for (let i = 0; i < numbered.length; i += 12) {
  const props = `out/lineup/sheet-${i / 12 + 1}.json`
  writeFileSync(props, JSON.stringify({ looks: numbered.slice(i, i + 12) }))
  printStills('Lineup', props, [0], `lineup-${i / 12 + 1}`, { half: false })
}
console.log(`[newsroom] lineup: ${numbered.length} of ${wanted.length} looks found`)
