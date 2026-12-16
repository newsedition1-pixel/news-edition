// WhatsApp Cloud API webhook (Coexistence through Dualhook), pure helpers, no network.
//
// Dualhook connects the business number with Meta's Embedded Signup and sets a Webhook Override, so
// Meta sends message webhooks for the number straight to /api/whatsapp/webhook; Dualhook forwards
// management events (template status, account updates) to the same URL with an X-Dualhook-Event
// header. In the Embedded Signup flow X-Hub-Signature-256 is signed by Dualhook's Meta app and
// cannot be checked here, so a POST is checked by its shape and by the WABA and phone number IDs
// of the connection (Dualhook docs, "Node.js Webhook Receiver").
//
// The site stores nothing from these webhooks: no phone numbers, no message text. The route only
// logs the field names, message types and ids, so the connection can be tested.

/** Fields Meta sends straight to the URL; each carries value.metadata.phone_number_id. */
export const MESSAGE_PATH_FIELDS = new Set(['messages', 'smb_message_echoes', 'history', 'smb_app_state_sync'])

/** Shortest verify token accepted: a short one could be guessed. */
export const MIN_VERIFY_TOKEN = 16

export interface WebhookIds {
  wabaId: string | null
  phoneNumberIds: string[]
}

/** Reads the connection's IDs from env values (WHATSAPP_WABA_ID, WHATSAPP_PHONE_NUMBER_ID: a comma list). */
export function webhookIds(wabaId: string | undefined, phoneNumberIds: string | undefined): WebhookIds {
  const waba = (wabaId ?? '').trim()
  const phones = (phoneNumberIds ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter((s) => /^\d{5,30}$/.test(s))
  return { wabaId: /^\d{5,30}$/.test(waba) ? waba : null, phoneNumberIds: phones }
}

function sameText(a: string, b: string): boolean {
  if (a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return diff === 0
}

/**
 * Meta's GET handshake. Returns the challenge to echo back, or null (answer 403).
 * Without a configured token of at least MIN_VERIFY_TOKEN characters nothing is verified.
 */
export function verifyChallenge(params: URLSearchParams, token: string | undefined): string | null {
  const expected = (token ?? '').trim()
  if (expected.length < MIN_VERIFY_TOKEN) return null
  const mode = params.get('hub.mode')
  const given = params.get('hub.verify_token') ?? ''
  const challenge = params.get('hub.challenge')
  if (mode !== 'subscribe' || !challenge || challenge.length > 200) return null
  return sameText(given, expected) ? challenge : null
}

export type PayloadCheck =
  | { ok: true; learning: boolean; wabaIds: string[]; phoneNumberIds: string[] }
  | { ok: false; reason: string }

type Change = { field?: unknown; value?: { metadata?: { phone_number_id?: unknown } } }
type Entry = { id?: unknown; changes?: unknown }

/**
 * Checks a POST body. With no IDs configured yet ("learning", right after the signup) any
 * well-formed WhatsApp envelope is accepted, so the one-time history sync is not rejected and the
 * IDs can be read from the log; once WHATSAPP_WABA_ID and WHATSAPP_PHONE_NUMBER_ID are set, a
 * payload for another account or number is refused.
 */
export function checkPayload(body: unknown, ids: WebhookIds): PayloadCheck {
  const b = body as { object?: unknown; entry?: unknown } | null
  if (!b || typeof b !== 'object' || b.object !== 'whatsapp_business_account') return { ok: false, reason: 'not a WhatsApp payload' }
  if (!Array.isArray(b.entry) || b.entry.length === 0) return { ok: false, reason: 'no entry' }
  const learning = !ids.wabaId || ids.phoneNumberIds.length === 0
  const wabaIds = new Set<string>()
  const phones = new Set<string>()
  for (const raw of b.entry as Entry[]) {
    if (!raw || typeof raw.id !== 'string') return { ok: false, reason: 'entry without id' }
    if (!learning && raw.id !== ids.wabaId) return { ok: false, reason: 'unknown WhatsApp account' }
    wabaIds.add(raw.id)
    if (!Array.isArray(raw.changes) || raw.changes.length === 0) return { ok: false, reason: 'entry without changes' }
    for (const change of raw.changes as Change[]) {
      if (typeof change?.field !== 'string') return { ok: false, reason: 'change without field' }
      if (!MESSAGE_PATH_FIELDS.has(change.field)) continue
      const phone = change.value?.metadata?.phone_number_id
      if (typeof phone !== 'string') return { ok: false, reason: 'message without phone_number_id' }
      if (!learning && !ids.phoneNumberIds.includes(phone)) return { ok: false, reason: 'unknown phone number' }
      phones.add(phone)
    }
  }
  return { ok: true, learning, wabaIds: [...wabaIds], phoneNumberIds: [...phones] }
}

/**
 * One log line per payload: field names, message types and ids, delivery statuses.
 * Never a phone number, a name or message text.
 */
export function summarisePayload(body: unknown): string[] {
  const lines: string[] = []
  const entries = (body as { entry?: unknown })?.entry
  if (!Array.isArray(entries)) return lines
  for (const entry of entries as Entry[]) {
    if (!Array.isArray(entry?.changes)) continue
    for (const change of entry.changes as Array<{ field?: unknown; value?: Record<string, unknown> }>) {
      const field = typeof change?.field === 'string' ? change.field : '?'
      const value = change?.value ?? {}
      if (field !== 'messages') {
        lines.push(`${field}: received`)
        continue
      }
      const messages = Array.isArray(value.messages) ? (value.messages as Array<{ type?: unknown; id?: unknown }>) : []
      for (const m of messages) lines.push(`message ${String(m?.type ?? '?')} ${String(m?.id ?? '?')}`)
      const statuses = Array.isArray(value.statuses) ? (value.statuses as Array<{ status?: unknown; id?: unknown }>) : []
      for (const s of statuses) lines.push(`status ${String(s?.status ?? '?')} ${String(s?.id ?? '?')}`)
      if (messages.length === 0 && statuses.length === 0) lines.push('messages: received')
    }
  }
  return lines
}
