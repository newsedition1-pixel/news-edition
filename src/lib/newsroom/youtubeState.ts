/** Pure helpers for the YouTube connect page's sign-in state, kept apart so tests can load them. */

/** Pulls `code` and `state` out of the address Google sent the browser to (or a bare query string). */
export function parseReturn(pasted: string): { code: string; state: string } | null {
  const s = pasted.trim()
  const query = s.includes('?') ? s.slice(s.indexOf('?') + 1) : s
  const q = new URLSearchParams(query.split('#')[0])
  const code = q.get('code')
  const state = q.get('state')
  return code && state && /^[\w./-]{10,512}$/.test(code) && /^[a-f0-9]{32}$/.test(state) ? { code, state } : null
}

const STATE_TTL_MS = 30 * 60 * 1000

/** Open sign-in states still inside their 30 minutes; reads the old single-object form too. */
export function readStates(raw: string | null | undefined, now: number): { state: string; at: number }[] {
  if (!raw) return []
  try {
    const j = JSON.parse(raw) as unknown
    const list = Array.isArray(j) ? j : [j]
    return list.filter(
      (s): s is { state: string; at: number } =>
        !!s && typeof s === 'object' && typeof (s as { state?: unknown }).state === 'string' && typeof (s as { at?: unknown }).at === 'number' && now - (s as { at: number }).at <= STATE_TTL_MS,
    )
  } catch {
    return []
  }
}
