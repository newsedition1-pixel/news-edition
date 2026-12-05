// Google AdSense identity helpers (pure, no network).
//
// The publisher ID comes from the AdSense account (Account > Account information) and is
// NOT known to the code. It is read from the env var ADSENSE_PUBLISHER_ID. While that var is
// empty or malformed nothing ad-related is emitted: no script, no meta tag, and /ads.txt
// answers 404. This keeps a made-up ID from ever going live.

/** Google's own certification authority ID for ads.txt lines (same for every AdSense publisher). */
export const GOOGLE_ADS_TXT_CERT_ID = 'f08c47fec0942fa0'

const PUB_ID = /^pub-\d{16}$/

/**
 * Accepts what people paste from AdSense: `pub-1234567890123456`, `ca-pub-1234567890123456`,
 * with stray spaces or quotes. Returns the canonical `pub-<16 digits>` or null.
 */
export function normalisePublisherId(raw: string | null | undefined): string | null {
  if (!raw) return null
  let id = raw.trim().replace(/^["']|["']$/g, '').trim().toLowerCase()
  if (id.startsWith('ca-')) id = id.slice(3)
  return PUB_ID.test(id) ? id : null
}

/** The `client` value used in the AdSense script URL and the verification meta tag. */
export function adsenseClient(publisherId: string | null): string | null {
  return publisherId ? `ca-${publisherId}` : null
}

/** URL of the AdSense loader script for a publisher ID. */
export function adsenseScriptSrc(publisherId: string): string {
  return `https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${encodeURIComponent(`ca-${publisherId}`)}`
}

/** The one line AdSense asks for in ads.txt, plus a trailing newline. */
export function adsTxtBody(publisherId: string): string {
  return `google.com, ${publisherId}, DIRECT, ${GOOGLE_ADS_TXT_CERT_ID}\n`
}

/** Reads and validates the configured publisher ID (null when AdSense is not set up). */
export function configuredPublisherId(env: Record<string, string | undefined> = process.env): string | null {
  return normalisePublisherId(env.ADSENSE_PUBLISHER_ID)
}

// ---------------------------------------------------------------------------------------------
// Manual ad units on article pages.
//
// Each unit is created in AdSense > Ads > By ad unit (Display ads, Responsive), which gives a
// numeric data-ad-slot ID. Like the publisher ID, a slot ID is never invented in code: a slot
// whose env var is empty or malformed simply renders nothing. Auto Ads keeps working alongside.

/** Where an article page can show a manual ad unit, and the env var holding its slot ID. */
export const AD_SLOT_ENV = {
  inArticle: 'ADSENSE_SLOT_IN_ARTICLE',
  afterArticle: 'ADSENSE_SLOT_AFTER_ARTICLE',
  sidebar: 'ADSENSE_SLOT_SIDEBAR',
} as const

export type AdPlacement = keyof typeof AD_SLOT_ENV

const SLOT_ID = /^\d{6,20}$/

/** Accepts a pasted data-ad-slot value (digits, maybe quoted). Returns the digits or null. */
export function normaliseSlotId(raw: string | null | undefined): string | null {
  if (!raw) return null
  const id = raw.trim().replace(/^["']|["']$/g, '').trim()
  return SLOT_ID.test(id) ? id : null
}

/** Slot ID for a placement, or null when that unit is not set up (or AdSense itself is not). */
export function configuredSlotId(
  placement: AdPlacement,
  env: Record<string, string | undefined> = process.env,
): string | null {
  if (!configuredPublisherId(env)) return null
  return normaliseSlotId(env[AD_SLOT_ENV[placement]])
}

/**
 * Splits article HTML after its Nth top-level paragraph so an in-article ad can sit between the
 * two halves. Returns null when the article is too short for an ad not to crowd it: it needs at
 * least `minParagraphs` paragraphs in total. Only `</p>` closings are counted, so lists, tables
 * and embeds are never cut through.
 */
export function splitAfterParagraph(
  html: string,
  after = 2,
  minParagraphs = 4,
): [string, string] | null {
  const closings = [...html.matchAll(/<\/p\s*>/gi)]
  if (closings.length < Math.max(after + 1, minParagraphs)) return null
  const cut = closings[after - 1]
  const at = cut.index! + cut[0].length
  return [html.slice(0, at), html.slice(at)]
}
