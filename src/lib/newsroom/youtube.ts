import 'server-only'
import { createCipheriv, createDecipheriv, createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import { getSetting, setSetting } from '@/lib/settings'
import { readStates } from './youtubeState'

export { parseReturn } from './youtubeState'

/**
 * YouTube access for the AI newsroom, connected once by a site admin from /api/newsroom/youtube.
 *
 * It reuses the site's existing Google OAuth client (the one made for the Indexing API, whose redirect address
 * is http://localhost:3001/oauth2callback) unless YOUTUBE_CLIENT_ID / YOUTUBE_CLIENT_SECRET / YOUTUBE_REDIRECT_URI
 * are set. The refresh token is stored encrypted (AES-256-GCM, key derived from BETTER_AUTH_SECRET) in the
 * settings table; the workflow only ever gets a one-hour access token from /api/newsroom/youtube-token.
 */
const TOKEN_KEY = 'newsroomYoutube'
const STATE_KEY = 'newsroomYoutubeState'
// youtube (manage) lets the daily tuner keep the channel's playlists and trailer up to date (owner 24 Dec 2026). A connection
// made before keeps uploading as it is; playlists and trailer start once the owner reconnects once at /api/newsroom/youtube.
const SCOPES = ['https://www.googleapis.com/auth/youtube.upload', 'https://www.googleapis.com/auth/youtube.readonly', 'https://www.googleapis.com/auth/youtube']

export function youtubeClient(): { id: string; secret: string; redirect: string } | null {
  const id = process.env.YOUTUBE_CLIENT_ID || process.env.GOOGLE_INDEXING_CLIENT_ID
  const secret = process.env.YOUTUBE_CLIENT_SECRET || process.env.GOOGLE_INDEXING_CLIENT_SECRET
  if (!id || !secret) return null
  return { id, secret, redirect: process.env.YOUTUBE_REDIRECT_URI || 'http://localhost:3001/oauth2callback' }
}

function key(): Buffer {
  const base = process.env.BETTER_AUTH_SECRET
  if (!base) throw new Error('BETTER_AUTH_SECRET is not set')
  return createHash('sha256').update(`newsroom-youtube:${base}`).digest()
}

function seal(text: string): string {
  const iv = randomBytes(12)
  const c = createCipheriv('aes-256-gcm', key(), iv)
  const body = Buffer.concat([c.update(text, 'utf8'), c.final()])
  return [iv, c.getAuthTag(), body].map((b) => b.toString('base64')).join('.')
}

function open(sealed: string): string | null {
  try {
    const [iv, tag, body] = sealed.split('.').map((s) => Buffer.from(s, 'base64'))
    const d = createDecipheriv('aes-256-gcm', key(), iv)
    d.setAuthTag(tag)
    return Buffer.concat([d.update(body), d.final()]).toString('utf8')
  } catch {
    return null
  }
}

interface Stored {
  token: string
  channel: string
  at: string
}

async function loadStored(): Promise<Stored | null> {
  const raw = await getSetting(TOKEN_KEY)
  if (!raw) return null
  try {
    return JSON.parse(raw) as Stored
  } catch {
    return null
  }
}

export async function youtubeStatus(): Promise<{ connected: boolean; channel?: string; at?: string }> {
  const s = await loadStored()
  return s ? { connected: true, channel: s.channel, at: s.at } : { connected: false }
}

/** The Google consent address; the state guards the paste-back against a link someone else made. */
export async function youtubeConsentUrl(): Promise<string | null> {
  const client = youtubeClient()
  if (!client) return null
  const state = randomBytes(16).toString('hex')
  // Keep the last few open sign-ins, so a second Google tab or a page reload does not void the first one.
  const now = Date.now()
  const open = readStates(await getSetting(STATE_KEY), now).slice(-4)
  await setSetting(STATE_KEY, JSON.stringify([...open, { state, at: now }]))
  const q = new URLSearchParams({
    client_id: client.id,
    redirect_uri: client.redirect,
    response_type: 'code',
    scope: SCOPES.join(' '),
    access_type: 'offline',
    prompt: 'consent',
    include_granted_scopes: 'false',
    state,
  })
  return `https://accounts.google.com/o/oauth2/v2/auth?${q}`
}

async function stateMatches(state: string): Promise<boolean> {
  const b = Buffer.from(state)
  return readStates(await getSetting(STATE_KEY), Date.now()).some((s) => {
    const a = Buffer.from(s.state)
    return a.length === b.length && timingSafeEqual(a, b)
  })
}

async function tokenRequest(params: Record<string, string>): Promise<Record<string, unknown>> {
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(params),
    signal: AbortSignal.timeout(15_000),
  })
  const j = (await res.json().catch(() => ({}))) as Record<string, unknown>
  if (!res.ok) throw new Error(String(j.error_description ?? j.error ?? `Google answered ${res.status}`))
  return j
}

/** Finishes the connection: swaps the code for a refresh token, checks the channel and stores the token. */
export async function youtubeConnect(code: string, state: string): Promise<{ ok: true; channel: string } | { ok: false; error: string }> {
  const client = youtubeClient()
  if (!client) return { ok: false, error: 'No Google OAuth client is set up on the site.' }
  if (!(await stateMatches(state))) return { ok: false, error: 'This sign-in link has expired or was not made here. Start again from step 1.' }
  await setSetting(STATE_KEY, '')
  try {
    const t = await tokenRequest({ code, client_id: client.id, client_secret: client.secret, redirect_uri: client.redirect, grant_type: 'authorization_code' })
    const refresh = typeof t.refresh_token === 'string' ? t.refresh_token : null
    const access = typeof t.access_token === 'string' ? t.access_token : null
    if (!refresh || !access) return { ok: false, error: 'Google did not give long-term access. Start again and allow every permission asked.' }
    const ch = await fetch('https://www.googleapis.com/youtube/v3/channels?part=snippet&mine=true', { headers: { Authorization: `Bearer ${access}` } })
    const cj = (await ch.json().catch(() => ({}))) as { items?: { snippet?: { title?: string } }[]; error?: { message?: string } }
    if (!ch.ok) return { ok: false, error: `YouTube refused: ${cj.error?.message ?? ch.status}. Is the YouTube Data API v3 turned on for this Google project?` }
    const channel = cj.items?.[0]?.snippet?.title
    if (!channel) return { ok: false, error: 'This Google account has no YouTube channel. Sign in with the account that owns the NewsEdition channel.' }
    await setSetting(TOKEN_KEY, JSON.stringify({ token: seal(refresh), channel, at: new Date().toISOString() } satisfies Stored))
    return { ok: true, channel }
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message.slice(0, 200) : 'Google sign-in failed' }
  }
}

export async function youtubeDisconnect(): Promise<void> {
  await setSetting(TOKEN_KEY, '')
}

/** A one-hour access token for uploads, or null when YouTube is not connected. */
export async function youtubeAccessToken(): Promise<{ token: string; channel: string } | null> {
  const client = youtubeClient()
  const s = await loadStored()
  if (!client || !s) return null
  const refresh = open(s.token)
  if (!refresh) return null
  const t = await tokenRequest({ refresh_token: refresh, client_id: client.id, client_secret: client.secret, grant_type: 'refresh_token' })
  return typeof t.access_token === 'string' ? { token: t.access_token, channel: s.channel } : null
}
