/**
 * Network retries for the IANS runs (31 Dec 2026). Two runs in a row (11:30 AM and 11:45 AM IST) stopped within two seconds with
 * only "fetch failed": a connection that could not be opened, which lost the 11:30 AM news package. fetchRetry tries again
 * after 5 and 20 seconds when fetch itself throws (no connection, DNS, reset); an HTTP answer, even an error, and a timeout are
 * returned or thrown at once. Only for requests that are safe to send twice (reads, sign-in). netCause names the host and
 * the reason, so the next failure says where it broke. Plain Node.
 */
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

/** True for a failed connection (undici's TypeError "fetch failed"), false for timeouts and everything else. */
export const isNetworkError = (e) => e instanceof TypeError && /fetch failed|network/i.test(String(e.message ?? ''))

export async function fetchRetry(url, init = {}, waits = [5_000, 20_000]) {
  for (let i = 0; ; i++) {
    try {
      // A timeout signal is single-use, so each try gets its own when the caller asked for one.
      const signal = init.timeoutMs ? AbortSignal.timeout(init.timeoutMs) : init.signal
      const { timeoutMs, ...rest } = init
      return await fetch(url, { ...rest, ...(signal ? { signal } : {}) })
    } catch (e) {
      if (!isNetworkError(e) || i >= waits.length) throw e
      console.log(`network: ${new URL(String(url)).host} did not answer${netCause(e) || ` (${e.message})`}; trying again in ${waits[i] / 1000} s`)
      await sleep(waits[i])
    }
  }
}

/** " (host: code)" from a fetch error's cause, or "". */
export function netCause(e) {
  let c = e?.cause
  if (Array.isArray(c?.errors) && c.errors[0]) c = c.errors[0] // several addresses tried: the first one's reason
  if (!c) return ''
  const code = c.code ?? ''
  const host = c.hostname ?? c.host ?? (typeof c.message === 'string' ? (c.message.match(/\b[a-z0-9.-]+\.[a-z]{2,}\b/i)?.[0] ?? '') : '')
  return ` (${[host, code || String(c.message ?? '').slice(0, 80)].filter(Boolean).join(': ')})`
}
