/**
 * Why the reports of a story could not be used (27 Dec 2026). Until then a story whose reports were
 * "unreadable" was skipped with one fixed sentence, so the runtime log could not tell a blocked page
 * (HTTP 403), a slow one (timeout), a paywall and a report that is simply too short apart: on 27 Dec 2026 the
 * production log showed 40 of 74 story attempts (about 12 hours) and 8 of 9 sports attempts (24 hours) ending that
 * way, with no way to say why.
 *
 * Pure (no network, no server-only import) so it can be unit-tested.
 */

export interface ReadAttempt {
  url: string
  /** Why the page did not load at all ("HTTP 403", "no answer within 12000 ms"); empty when it loaded. */
  reason?: string
  /** Words found on the page, when it loaded. */
  wordCount?: number
  paywalled?: boolean
}

function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '')
  } catch {
    return 'invalid url'
  }
}

/** One report in a few words: `ndtv.com: HTTP 403`, `thehindu.com: 180 words (needs 250)`, `hindustantimes.com: paywall`. */
export function describeAttempt(a: ReadAttempt, minWords: number): string {
  const host = hostOf(a.url)
  if (a.reason) return `${host}: ${a.reason}`
  if (a.wordCount === undefined) return `${host}: not loaded`
  if (a.paywalled) return `${host}: paywall`
  if (a.wordCount < minWords) return `${host}: ${a.wordCount} words (needs ${minWords})`
  return `${host}: ${a.wordCount} words, readable`
}

/**
 * The reasons for the log line and the skip message, one per report (at most `max`). `usableWords` is what the
 * readable reports add up to; when it is under `minTotal` but not zero, that is said first.
 */
export function unreadableDetail(
  attempts: ReadAttempt[],
  opts: { minWords: number; usableWords?: number; minTotal?: number; max?: number }
): string {
  const parts = attempts.slice(0, opts.max ?? 6).map((a) => describeAttempt(a, opts.minWords))
  if (opts.usableWords && opts.minTotal && opts.usableWords < opts.minTotal) {
    parts.unshift(`usable reports add up to ${opts.usableWords} words (needs ${opts.minTotal})`)
  }
  return parts.join('; ')
}
