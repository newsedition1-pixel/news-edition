/**
 * Pure helpers for the site's own mail: the owner's Admin test mail (1 Jan 2027, owner: "Haan, dono banao") and the limit on
 * password-reset mails. No database or network here, so node --test can run them.
 */

/** Settings key: the Admin test mail's recent send times and its last result. */
export const MAIL_TEST_LOG_KEY = 'mailTestLog'
/** Settings key: per account, the times a password-reset mail was sent. */
export const PASSWORD_RESET_LOG_KEY = 'passwordResetMailLog'

export const MAIL_TEST_GAP_MS = 2 * 60 * 1000
export const MAIL_TEST_DAILY_MAX = 5
export const RESET_MAIL_WINDOW_MS = 60 * 60 * 1000
export const RESET_MAIL_MAX = 3

const DAY_MS = 24 * 60 * 60 * 1000

export interface MailTestResult {
  at: number
  ok: boolean
  /** Masked recipient(s), e.g. "ne••••@gmail.com". */
  to: string
  /** What the mail server said, or the error, in one line. Never holds the password. */
  detail: string
}

export interface MailTestLog {
  times: number[]
  last: MailTestResult | null
}

export function parseMailTestLog(raw: string | null | undefined): MailTestLog {
  try {
    const v = JSON.parse(raw || '{}') as Partial<MailTestLog>
    const times = Array.isArray(v.times) ? v.times.filter((t): t is number => typeof t === 'number' && Number.isFinite(t)) : []
    const l = v.last
    const last = l && typeof l === 'object' && typeof l.at === 'number' && typeof l.ok === 'boolean'
      ? { at: l.at, ok: l.ok, to: String(l.to ?? ''), detail: String(l.detail ?? '') }
      : null
    return { times, last }
  } catch {
    return { times: [], last: null }
  }
}

/** How long to wait before the next test mail, in ms; 0 means it can go now. */
export function mailTestWait(times: number[], now: number): number {
  const recent = times.filter((t) => now - t < DAY_MS).sort((a, b) => a - b)
  if (recent.length >= MAIL_TEST_DAILY_MAX) return Math.max(1, recent[0] + DAY_MS - now)
  const lastSent = recent[recent.length - 1]
  if (lastSent !== undefined && now - lastSent < MAIL_TEST_GAP_MS) return lastSent + MAIL_TEST_GAP_MS - now
  return 0
}

/** Keeps only the last day of send times. */
export function pruneTimes(times: number[], now: number, windowMs = DAY_MS): number[] {
  return times.filter((t) => now - t < windowMs)
}

/** "newsedition1@gmail.com" -> "ne••••@gmail.com", so the Admin page never prints the whole address. */
export function maskEmail(email: string): string {
  const [name, domain] = email.trim().split('@')
  if (!name || !domain) return '••••'
  return `${name.slice(0, 2)}••••@${domain}`
}

/** One line from a nodemailer error: code, server reply code and the first line of the reply. Cut to 200 characters. */
export function describeSmtpError(error: unknown, secret?: string): string {
  const e = (error && typeof error === 'object' ? error : {}) as Record<string, unknown>
  const parts: string[] = []
  if (typeof e.code === 'string') parts.push(e.code)
  if (typeof e.responseCode === 'number') parts.push(String(e.responseCode))
  const text = typeof e.response === 'string' && e.response ? e.response : typeof e.message === 'string' ? e.message : String(error)
  parts.push(text.split('\n')[0].trim())
  let line = parts.join(' · ')
  if (secret && secret.length >= 4) line = line.split(secret).join('••••')
  return line.slice(0, 200)
}

/** Per-account reset-mail log: { accountId: [send times] }. */
export function parseResetLog(raw: string | null | undefined): Record<string, number[]> {
  try {
    const v = JSON.parse(raw || '{}') as Record<string, unknown>
    const out: Record<string, number[]> = {}
    for (const [k, list] of Object.entries(v && typeof v === 'object' ? v : {})) {
      if (Array.isArray(list)) out[k] = list.filter((t): t is number => typeof t === 'number' && Number.isFinite(t))
    }
    return out
  } catch {
    return {}
  }
}

/**
 * Records a reset mail for one account if it is within the limit (3 an hour). Returns the updated log, or null when the
 * limit is reached and no mail should go. Entries older than the window are dropped, so the log stays small.
 */
export function takeResetSlot(log: Record<string, number[]>, accountId: string, now: number): Record<string, number[]> | null {
  const next: Record<string, number[]> = {}
  for (const [k, list] of Object.entries(log)) {
    const kept = pruneTimes(list, now, RESET_MAIL_WINDOW_MS)
    if (kept.length) next[k] = kept
  }
  const mine = next[accountId] ?? []
  if (mine.length >= RESET_MAIL_MAX) return null
  next[accountId] = [...mine, now]
  return next
}
