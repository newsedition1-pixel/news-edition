/**
 * Government photos for the news package (owner 28 Dec 2026: "Haan, niyam jodo"). A photo is taken only from a page of a
 * site whose published copyright policy allows reuse free of charge, without prior permission, with the source
 * acknowledged, and only from the release the story itself cites (so the photo shows the same event, never a misleading
 * context). Read on 28 Dec 2026:
 *   PIB  https://pib.gov.in/Content/102_2_Copyright-Policy.aspx  ("there is no need for any prior approval for using the content")
 *   PMO  https://www.pmindia.gov.in/?p=156                     ("Material featured on this website may be reproduced free of charge")
 * Both ask that the source be "prominently acknowledged" and exclude third-party material, so only files the site itself
 * hosts in its own upload folders are used, and the credit goes on the photo card and in the upload words.
 * Not used: X accounts (their media is not covered by these website policies), party or leaders' own handles, news agencies
 * and channels, videos and audio (on these pages they are YouTube embeds), and every site that asks for permission first
 * (NITI Aayog, Rashtrapati Bhavan, UP Police, most ministries). Pure parts are unit-tested in govsource.test.mjs.
 */
export const GOV_SOURCES = [
  {
    id: 'pib',
    pageHosts: ['pib.gov.in', 'www.pib.gov.in'],
    // PIB's own uploads (photo gallery and release photos), never a logo or an icon.
    media: (u) => u.hostname === 'static.pib.gov.in' && /^\/WriteReadData\//i.test(u.pathname),
    tag: 'फोटो: PIB',
    credit: 'फोटो: पत्र सूचना कार्यालय (PIB), भारत सरकार',
    policy: 'https://pib.gov.in/Content/102_2_Copyright-Policy.aspx',
  },
  {
    id: 'pmo',
    pageHosts: ['pmindia.gov.in', 'www.pmindia.gov.in'],
    media: (u) => ['pmindia.gov.in', 'www.pmindia.gov.in', 'cdn.pmindia.gov.in'].includes(u.hostname) && /\/wp-content\/uploads\//i.test(u.pathname),
    tag: 'फोटो: PMO',
    credit: 'फोटो: प्रधानमंत्री कार्यालय (pmindia.gov.in), भारत सरकार',
    policy: 'https://www.pmindia.gov.in/?p=156',
  },
]

const NOT_A_PHOTO = /logo|emblem|icon|banner|flag|sprite|button|social|share|whatsapp|facebook|twitter|youtube|instagram|qr|arrow|loader|avatar|default/i

export function sourceFor(pageUrl) {
  try {
    const u = new URL(pageUrl)
    return u.protocol === 'https:' ? GOV_SOURCES.find((s) => s.pageHosts.includes(u.hostname)) ?? null : null
  } catch {
    return null
  }
}

/** Photo URLs on a source page: the site's own uploads only, in page order, at most `max`. */
export function photoUrls(html, pageUrl, max = 3) {
  const src = sourceFor(pageUrl)
  if (!src) return []
  const out = []
  for (const m of String(html).matchAll(/<img\b[^>]*?\ssrc\s*=\s*["']([^"']+)["']/gi)) {
    let u
    try {
      u = new URL(m[1].replace(/&amp;/g, '&'), pageUrl)
      u.pathname = u.pathname.replace(/\/{2,}/g, '/')
    } catch {
      continue
    }
    if (u.protocol !== 'https:' || !src.media(u) || !/\.(jpe?g|png|webp)$/i.test(u.pathname) || NOT_A_PHOTO.test(u.pathname)) continue
    if (!out.includes(u.href)) out.push(u.href)
    if (out.length >= max) break
  }
  return out
}

/** Downloads up to `max` photos from the story's own government source pages; each comes with its on-screen tag and credit. */
export async function govPhotos(pages, { fetch: f = fetch, max = 1, log = () => {} } = {}) {
  const found = []
  for (const page of pages ?? []) {
    const src = sourceFor(page)
    if (!src) continue
    try {
      const res = await f(page, { headers: { 'User-Agent': 'NewsEditionBot/1.0 (https://newsedition.in/editorial-policy)' }, signal: AbortSignal.timeout(20_000), redirect: 'follow' })
      // A redirect to another site is not the source page any more.
      if (!res.ok || (res.url && !sourceFor(res.url))) continue
      for (const url of photoUrls(await res.text(), res.url || page)) {
        const img = await f(url, { signal: AbortSignal.timeout(30_000) })
        if (!img.ok || !/^image\//.test(img.headers.get('content-type') ?? 'image/')) continue
        const bytes = Buffer.from(await img.arrayBuffer())
        if (bytes.length < 40_000) continue // thumbnails and small graphics
        found.push({ bytes, url, page, tag: src.tag, credit: `${src.credit} (${page})` })
        log(`government photo from ${src.id}: ${url}`)
        if (found.length >= max) return found
      }
    } catch (err) {
      log(`government page not read (${page}): ${err instanceof Error ? err.message : err}`)
    }
  }
  return found
}
