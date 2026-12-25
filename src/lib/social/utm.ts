/**
 * Campaign tags on the article links NewsEdition's own social posts carry (25 Dec 2026, website growth task).
 * In-app browsers (Telegram, Instagram, WhatsApp, many Facebook and X apps) send no referrer, so without a tag a reader
 * who came from a social post looks like a "direct" visit and the site cannot tell which platform sends readers.
 * With the tag, Google Analytics shows each platform as its own source. The page's canonical URL stays the bare
 * article URL, so search engines index one address. SOCIAL_UTM=off turns the tags off. Pure, unit-tested.
 */
export type UtmSource = 'telegram' | 'x' | 'facebook' | 'linkedin' | 'instagram'

export function utmOn(env: Record<string, string | undefined> = process.env): boolean {
  return (env.SOCIAL_UTM ?? '').trim().toLowerCase() !== 'off'
}

/** `url` with utm_source, utm_medium=social and utm_campaign=auto_share; unchanged when it already has a utm_source or is not a URL. */
export function withUtm(url: string, source: UtmSource, env: Record<string, string | undefined> = process.env): string {
  if (!utmOn(env)) return url
  try {
    const u = new URL(url)
    if (u.searchParams.has('utm_source')) return url
    u.searchParams.set('utm_source', source)
    u.searchParams.set('utm_medium', 'social')
    u.searchParams.set('utm_campaign', 'auto_share')
    return u.toString()
  } catch {
    return url
  }
}
