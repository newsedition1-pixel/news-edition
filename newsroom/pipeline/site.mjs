/** Calls to the NewsEdition site from a workflow run, proved with GitHub's OIDC token (no site secret stored on GitHub). Plain Node. */
import { fetchRetry } from './netretry.mjs'
const SITE = (process.env.SITE_URL || 'https://newsedition.in').replace(/\/$/, '')

async function oidcToken() {
  const base = process.env.ACTIONS_ID_TOKEN_REQUEST_URL
  if (!base) throw new Error('no GitHub OIDC token (the workflow needs permissions: id-token: write)')
  const res = await fetchRetry(`${base}${base.includes('?') ? '&' : '?'}audience=${encodeURIComponent('https://newsedition.in')}`, {
    headers: { Authorization: `bearer ${process.env.ACTIONS_ID_TOKEN_REQUEST_TOKEN}` },
  })
  if (!res.ok) throw new Error(`OIDC token request failed: ${res.status}`)
  return (await res.json()).value
}

export async function site(path, init = {}) {
  // A read (no body) is tried again when the connection fails (netretry.mjs, 31 Dec 2026); a POST is never sent twice.
  const go = init.body || (init.method && init.method !== 'GET') ? (u, i) => fetch(u, { ...i, signal: AbortSignal.timeout(300_000) }) : (u, i) => fetchRetry(u, { ...i, timeoutMs: 300_000 })
  const res = await go(`${SITE}${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${await oidcToken()}`, ...(init.body ? { 'Content-Type': 'application/json' } : {}) },
  })
  const text = await res.text()
  let body = {}
  try { body = JSON.parse(text) } catch { /* not JSON */ }
  if (!res.ok) throw new Error(`${path} ${res.status}: ${body.error ?? text.slice(0, 200)}${body.reason ? ` (${body.reason})` : ''}`)
  return body
}
