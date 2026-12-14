// WhatsApp follow / opt-in helpers (pure, no network).
//
// Two ways for a reader to get NewsEdition on WhatsApp, both started by the reader:
//
// 1. WhatsApp Channel (free broadcast, unlimited followers, no per-message cost). Its invite link
//    comes from the WhatsApp app (Updates > Channels > your channel > Share) and is read from
//    WHATSAPP_CHANNEL_URL.
// 2. Chat alerts on the business number (WHATSAPP_NUMBER): the button opens WhatsApp with
//    "START" already typed. The reader presses send themselves, which is the opt-in Meta asks
//    for before any template message, and "STOP" ends it. Nothing is ever sent to a number
//    the reader did not message first.
//
// Neither value is known to the code: while a variable is empty or malformed its button is not
// shown, so a made-up link or number can never go live.

const CHANNEL_HOSTS = new Set(['whatsapp.com', 'www.whatsapp.com'])
const CHANNEL_CODE = /^[A-Za-z0-9]{10,40}$/

/** The text typed for the reader when they tap "Get alerts in chat". */
export const WHATSAPP_OPT_IN_TEXT = 'START news alerts'

/**
 * Accepts a channel invite link as WhatsApp shares it (`https://whatsapp.com/channel/0029Va...`,
 * with or without `www.`, stray spaces, quotes or a query string). Returns the canonical
 * `https://whatsapp.com/channel/<code>` or null.
 */
export function normaliseChannelUrl(raw: string | null | undefined): string | null {
  if (!raw) return null
  const text = raw.trim().replace(/^["']|["']$/g, '').trim()
  let url: URL
  try {
    url = new URL(text)
  } catch {
    return null
  }
  if (url.protocol !== 'https:' || !CHANNEL_HOSTS.has(url.hostname.toLowerCase())) return null
  const parts = url.pathname.split('/').filter(Boolean)
  if (parts.length !== 2 || parts[0] !== 'channel' || !CHANNEL_CODE.test(parts[1])) return null
  return `https://whatsapp.com/channel/${parts[1]}`
}

/**
 * Accepts a phone number in international form, the way people write it: `+91 98765 43210`,
 * `91-9876543210`, `0091 9876543210`. A bare 10-digit Indian mobile number (starting 6-9) gets
 * the 91 country code. Returns digits only (what wa.me wants) or null.
 */
export function normaliseWhatsAppNumber(raw: string | null | undefined): string | null {
  if (!raw) return null
  let digits = raw.trim().replace(/^["']|["']$/g, '').replace(/[\s\-().]/g, '')
  if (digits.startsWith('+')) digits = digits.slice(1)
  else if (digits.startsWith('00')) digits = digits.slice(2)
  if (!/^\d+$/.test(digits)) return null
  if (/^[6-9]\d{9}$/.test(digits)) digits = `91${digits}`
  if (digits.startsWith('0')) return null
  return digits.length >= 10 && digits.length <= 15 ? digits : null
}

/** wa.me click-to-chat link with the opt-in text typed in (the reader still presses send). */
export function optInChatUrl(number: string, text: string = WHATSAPP_OPT_IN_TEXT): string {
  return `https://wa.me/${number}?text=${encodeURIComponent(text)}`
}

export interface WhatsAppConfig {
  channelUrl: string | null
  chatUrl: string | null
}

/** Reads and validates both settings; `null` for each one that is not set up. */
export function whatsappConfig(env: Record<string, string | undefined> = process.env): WhatsAppConfig {
  const number = normaliseWhatsAppNumber(env.WHATSAPP_NUMBER)
  return {
    channelUrl: normaliseChannelUrl(env.WHATSAPP_CHANNEL_URL),
    chatUrl: number ? optInChatUrl(number) : null,
  }
}
