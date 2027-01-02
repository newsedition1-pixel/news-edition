/**
 * The IANS video wire, shared by the single statement Reels (auto.mjs) and the news packages (package.mjs): sign-in with the
 * repository secrets IANS_USERNAME / IANS_PASSWORD, the newest Hindi short videos, a HEAD check of a clip file, and a look at a
 * downloaded clip (length, and "Source"-like text burned into its frames, read by OCR). Secrets are never printed.
 */
import { execFileSync } from 'node:child_process'
import { listItems } from './pick.mjs'
import { fetchRetry } from '../pipeline/netretry.mjs'

const API = 'https://cms.iansnews.in/api'
/**
 * The IANS server sometimes takes no connection for a minute or two (31 Dec 2026: ETIMEDOUT at 2:30 PM, 4:00 PM and 4:45 PM IST,
 * each still failing after 5 + 20 s, which lost the 4 PM statement Reel). Sign-in and the list wait longer: after 5, 20, 60 and
 * 120 seconds, about three and a half minutes in all. The other hosts keep the short waits (netretry.mjs).
 */
const IANS_WAITS = [5_000, 20_000, 60_000, 120_000]
const env = (k) => (process.env[k] ?? '').trim()
let log = (s) => console.log(s)
export const setLog = (fn) => { log = fn }

/** The sign-in token from the IANS login answer: the first long string under a token-like key. Never printed. */
function tokenFrom(j) {
  const stack = [j]
  while (stack.length) {
    const v = stack.pop()
    if (!v || typeof v !== 'object') continue
    for (const [k, x] of Object.entries(v)) {
      if (typeof x === 'string' && /^(token|key|access|access_token|auth_token|jwt)$/i.test(k) && x.length >= 20) return x
      if (x && typeof x === 'object') stack.push(x)
    }
  }
  return null
}

export async function signIn() {
  const username = env('IANS_USERNAME')
  const password = process.env.IANS_PASSWORD ?? ''
  if (!username || !password) throw new Error('IANS_USERNAME and IANS_PASSWORD secrets are not set')
  // The portal's own login form posts multipart form data with "username" and "password" (seen in its public script,
  // 30 Dec 2026); the answer carries the token under "token", sent back as "Authorization: Bearer <token>".
  const form = new FormData()
  form.append('username', username)
  form.append('password', password)
  const res = await fetchRetry(`${API}/login/`, { method: 'POST', body: form, timeoutMs: 30_000 }, IANS_WAITS)
  const j = await res.json().catch(() => ({}))
  const token = res.ok ? tokenFrom(j) : null
  if (token) { log('login: ok'); return token }
  // Only the answer's keys and any short message, never the token or what was sent.
  const msg = typeof j?.message === 'string' ? j.message : typeof j?.detail === 'string' ? j.detail : typeof j?.error === 'string' ? j.error : ''
  log(`login: ${res.status}${res.ok ? ' but no token in the answer' : ''}; answer keys ${Object.keys(j ?? {}).slice(0, 8).join(', ') || 'none'}${msg ? `; message: ${msg.replaceAll(username, '<user>').slice(0, 120)}` : ''}`)
  throw new Error('IANS sign-in failed')
}

/** The newest Hindi short videos, trying the usual token header forms; returns the items and the header form that worked. */
export async function listShorts(token, page = 1) {
  const url = `${API}/elastic/video/list/?language=hindi&tags=short_videos&page=${Math.max(1, Math.floor(page) || 1)}`
  for (const scheme of ['Bearer', 'Token', 'JWT']) {
    const res = await fetchRetry(url, { headers: { Authorization: `${scheme} ${token}` }, timeoutMs: 30_000 }, IANS_WAITS)
    if (res.status === 401 || res.status === 403) continue
    if (!res.ok) throw new Error(`IANS list answered ${res.status}`)
    const j = await res.json()
    const items = listItems(j)
    log(`list: ${items.length} items (header ${scheme}; answer keys ${Object.keys(j ?? {}).slice(0, 8).join(', ')}; item keys ${Object.keys(items[0] ?? {}).slice(0, 12).join(', ')})`)
    return items
  }
  throw new Error('IANS list refused every token header form')
}

/** What Haryana news is searched by: the state in both spellings, and the leaders whose clips often leave the state's name out. */
export const HARYANA_SEARCH = ['हरियाणा', 'haryana', 'नायब सैनी', 'सुरजेवाला', 'मनोहर लाल', 'हुड्डा', 'शैलजा', 'अनिल विज', 'चौटाला']
/**
 * The newest clips on Haryana, in any section and of any length (owner 31 Dec 2026, Haryana packages), and the same search among
 * the short videos: the plain search leaves some of those out, mostly the leaders' own statements (seen 1 Jan 2027).
 */
export async function listHaryana(token) {
  const items = await listSearch(token, HARYANA_SEARCH)
  log(`search: ${items.length} clips on Haryana and its leaders`)
  return items
}

/** The newest clips found by these words, in any section and of any length, and the same among the short videos. */
export async function listSearch(token, words) {
  const asks = words.flatMap((q) => ['', 'language=hindi&tags=short_videos&'].map((f) => `${f}query=${encodeURIComponent(q)}&page=1`))
  const lists = await Promise.all(asks.map(async (ask) => {
    const res = await fetchRetry(`${API}/elastic/video/list/?${ask}`, { headers: { Authorization: `Bearer ${token}` }, timeoutMs: 30_000 }, IANS_WAITS)
    if (!res.ok) throw new Error(`IANS search answered ${res.status}`)
    return listItems(await res.json())
  }))
  const byId = new Map(lists.flat().map((it) => [String(it?.id ?? JSON.stringify(it).slice(0, 200)), it]))
  return [...byId.values()]
}

export async function fileOk(url) {
  const res = await fetchRetry(url, { method: 'HEAD', timeoutMs: 20_000 })
  const len = Number(res.headers.get('content-length') || 0)
  return res.ok && /video\/mp4/.test(res.headers.get('content-type') || '') && len > 50_000 && len <= 300 * 1024 * 1024
}

/** Duration, and whether any of four frames shows "Source"-like text in its top or bottom quarter (tesseract OCR). */
export function inspect(path) {
  const dur = Number(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', path]).toString().trim() || 0)
  let ocr = ''
  for (const f of [0.08, 0.3, 0.55, 0.8]) {
    const at = Math.max(0.3, dur * f).toFixed(2)
    for (const [name, crop] of [['top', 'iw:ih/4:0:0'], ['bottom', 'iw:ih/4:0:ih*3/4']]) {
      try {
        execFileSync('ffmpeg', ['-v', 'error', '-y', '-ss', at, '-i', path, '-frames:v', '1', '-vf', `crop=${crop},scale=iw*2:-1`, `out/ocr-${name}.png`])
        ocr += ' ' + execFileSync('tesseract', [`out/ocr-${name}.png`, '-', '-l', 'eng+hin'], { stdio: ['ignore', 'pipe', 'ignore'] }).toString()
      } catch { /* a frame that cannot be read is skipped */ }
    }
  }
  return { dur, ocr: ocr.replace(/\s+/g, ' ').trim() }
}

