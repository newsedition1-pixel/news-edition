import 'server-only'
import { createCipheriv, createDecipheriv, createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import { getSetting, setSetting } from '@/lib/settings'
import { LINKEDIN_VERSION_DEFAULT, type ChannelConfig } from './channels'

/**
 * LinkedIn access for the NewsEdition company Page, connected once by a site admin from /api/social/linkedin (December 2026).
 *
 * The LinkedIn app "NewsEdition Auto Publisher" (Community Management API) gives LINKEDIN_CLIENT_ID and LINKEDIN_CLIENT_SECRET;
 * its authorised redirect address must be LINKEDIN_REDIRECT_URI (default https://newsedition.in/api/social/linkedin).
 * The tokens are stored encrypted (AES-256-GCM, key derived from BETTER_AUTH_SECRET) in the settings table. An access token
 * lasts 60 days; when LinkedIn also gives a refresh token (a year) it is renewed here by itself, otherwise the page is opened again.
 * LINKEDIN_ACCESS_TOKEN in the environment, when set, wins over the stored one.
 */
const TOKEN_KEY = 'socialLinkedIn'
const STATE_KEY = 'socialLinkedInState'
const SCOPES = ['w_organization_social', 'r_organization_social']
/** The NewsEdition company Page (linkedin.com/company/133374707). LINKEDIN_ORG_ID overrides. */
export const LINKEDIN_ORG_DEFAULT = '133374707'

export function linkedInClient(): { id: string; secret: string; redirect: string } | null {
  const id = (process.env.LINKEDIN_CLIENT_ID ?? '').trim()
  const secret = (process.env.LINKEDIN_CLIENT_SECRET ?? '').trim()
  if (!id || !secret) return null
  const site = (process.env.NEXT_PUBLIC_SITE_URL || 'https://newsedition.in').replace(/\/$/, '')
  return { id, secret, redirect: process.env.LINKEDIN_REDIRECT_URI || `${site}/api/social/linkedin` }
}

function key(): Buffer {
  const base = process.env.BETTER_AUTH_SECRET
  if (!base) throw new Error('BETTER_AUTH_SECRET is not set')
  return createHash('sha256').update(`social-linkedin:${base}`).digest()
}

function seal(text: string): string {
  const iv = randomBytes(12)
  const c = createCipheriv('aes-256-gcm', key(), iv)
  const body = Buffer.concat([c.update(text, 'utf8'), c.final()])
  return [iv, c.getAuthTag(), body].map((b) => b.toString('base64')).join('.')
}

function open(sealed: string | undefined): string | null {
  if (!sealed) return null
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
  access: string
  /** Epoch ms when the access token runs out. */
  expiresAt: number
  refresh?: string
  refreshExpiresAt?: number
  at: string
}

async function loadStored(): Promise<Stored | null> {
  const raw = await getSetting(TOKEN_KEY)
  if (!raw) return null
  try {
    const s = JSON.parse(raw) as Stored
    return s && typeof s.access === 'string' ? s : null
  } catch {
    return null
  }
}

export async function linkedInStatus(): Promise<{ connected: boolean; at?: string; expiresAt?: number; renews: boolean }> {
  const s = await loadStored()
  return s ? { connected: true, at: s.at, expiresAt: s.expiresAt, renews: !!s.refresh } : { connected: false, renews: false }
}

export async function linkedInConsentUrl(): Promise<string | null> {
  const client = linkedInClient()
  if (!client) return null
  const state = randomBytes(16).toString('hex')
  await setSetting(STATE_KEY, JSON.stringify({ state, at: Date.now() }))
  const q = new URLSearchParams({ response_type: 'code', client_id: client.id, redirect_uri: client.redirect, state, scope: SCOPES.join(' ') })
  return `https://www.linkedin.com/oauth/v2/authorization?${q}`
}

async function stateMatches(state: string): Promise<boolean> {
  const raw = await getSetting(STATE_KEY)
  if (!raw || !/^[a-f0-9]{32}$/.test(state)) return false
  try {
    const s = JSON.parse(raw) as { state: string; at: number }
    if (Date.now() - s.at > 30 * 60 * 1000) return false
    const a = Buffer.from(s.state)
    const b = Buffer.from(state)
    return a.length === b.length && timingSafeEqual(a, b)
  } catch {
    return false
  }
}

async function tokenRequest(params: Record<string, string>): Promise<Record<string, unknown>> {
  const res = await fetch('https://www.linkedin.com/oauth/v2/accessToken', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(params),
    signal: AbortSignal.timeout(15_000),
  })
  const j = (await res.json().catch(() => ({}))) as Record<string, unknown>
  if (!res.ok) throw new Error(String(j.error_description ?? j.error ?? `LinkedIn answered ${res.status}`))
  return j
}

function toStored(t: Record<string, unknown>, keepRefresh?: Stored): Stored | null {
  if (typeof t.access_token !== 'string') return null
  const now = Date.now()
  const refresh = typeof t.refresh_token === 'string' ? seal(t.refresh_token) : keepRefresh?.refresh
  const refreshExpiresAt = typeof t.refresh_token_expires_in === 'number' ? now + t.refresh_token_expires_in * 1000 : keepRefresh?.refreshExpiresAt
  return {
    access: seal(t.access_token),
    expiresAt: now + (typeof t.expires_in === 'number' ? t.expires_in : 60 * 24 * 3600) * 1000,
    ...(refresh ? { refresh, refreshExpiresAt } : {}),
    at: new Date().toISOString(),
  }
}

/** Finishes the connection: swaps LinkedIn's code for tokens and stores them. */
export async function linkedInConnect(code: string, state: string): Promise<{ ok: true } | { ok: false; error: string }> {
  const client = linkedInClient()
  if (!client) return { ok: false, error: 'The site has no LinkedIn app keys (LINKEDIN_CLIENT_ID / LINKEDIN_CLIENT_SECRET).' }
  if (!(await stateMatches(state))) return { ok: false, error: 'This sign-in link has expired or was not made here. Start again.' }
  await setSetting(STATE_KEY, '')
  try {
    const t = await tokenRequest({ grant_type: 'authorization_code', code, redirect_uri: client.redirect, client_id: client.id, client_secret: client.secret })
    const stored = toStored(t)
    if (!stored) return { ok: false, error: 'LinkedIn gave no access token.' }
    await setSetting(TOKEN_KEY, JSON.stringify(stored))
    return { ok: true }
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message.slice(0, 200) : 'LinkedIn sign-in failed' }
  }
}

export async function linkedInDisconnect(): Promise<void> {
  await setSetting(TOKEN_KEY, '')
}

/** A usable access token: the environment's, or the stored one (renewed with the refresh token in its last week). */
export async function linkedInAccessToken(): Promise<string | null> {
  const env = (process.env.LINKEDIN_ACCESS_TOKEN ?? '').trim()
  if (env) return env
  const s = await loadStored()
  if (!s) return null
  const week = 7 * 24 * 3600 * 1000
  const client = linkedInClient()
  const refresh = open(s.refresh)
  if (refresh && client && s.expiresAt - Date.now() < week) {
    try {
      const t = await tokenRequest({ grant_type: 'refresh_token', refresh_token: refresh, client_id: client.id, client_secret: client.secret })
      const next = toStored(t, s)
      if (next) {
        await setSetting(TOKEN_KEY, JSON.stringify(next))
        return open(next.access)
      }
    } catch (e) {
      console.error('LinkedIn token refresh failed:', e instanceof Error ? e.message : e)
    }
  }
  return s.expiresAt > Date.now() ? open(s.access) : null
}

/** Adds the LinkedIn Page to a channel config when a token is available (env or connected here). Never throws. */
export async function withLinkedIn(cfg: ChannelConfig): Promise<ChannelConfig> {
  if (cfg.linkedin) return cfg
  try {
    const token = await linkedInAccessToken()
    if (!token) return cfg
    const org = (process.env.LINKEDIN_ORG_ID ?? '').trim()
    const version = (process.env.LINKEDIN_API_VERSION ?? '').trim()
    return { ...cfg, linkedin: { orgId: /^\d+$/.test(org) ? org : LINKEDIN_ORG_DEFAULT, token, version: /^\d{6}$/.test(version) ? version : LINKEDIN_VERSION_DEFAULT } }
  } catch {
    return cfg
  }
}
