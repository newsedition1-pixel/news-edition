// Shared SEO helpers: one place for site identity, title/description rules and
// JSON-LD builders, so home / category / article / author pages stay consistent.
// Pure functions only (no DB, no Next imports) so they are easy to unit-test.

import { slugify } from './utils'

export const siteUrl = process.env.NEXT_PUBLIC_SITE_URL || 'https://newsedition.in'
export const SITE_NAME = 'NewsEdition'
export const SITE_LOCALE = 'en_IN'
export const SITE_LANGUAGE = 'en-IN'
// Must match the X handle the footer links to (https://x.com/NewsEdition_1).
export const TWITTER_HANDLE = '@NewsEdition_1'
export const FEED_PATH = '/feed.xml'

// Publisher logo (rendered by src/app/logo.png/route.tsx, 200x60 — within Google's 600x60 limit).
export const LOGO = { url: `${siteUrl}/logo.png`, width: 200, height: 60 }

// Sitewide share image (src/app/opengraph-image.tsx). A page that sets its own `openGraph` loses the inherited
// one (category and author pages had no og:image), so such pages list this one explicitly.
export const DEFAULT_OG_IMAGE = {
  url: `${siteUrl}/opengraph-image`,
  width: 1200,
  height: 630,
  alt: `${SITE_NAME} — Breaking News, Latest Updates`,
}

// Only profiles that exist. The About page marks LinkedIn as "coming soon", so no LinkedIn URL is listed.
export const SAME_AS = [
  'https://newsedition.medium.com',
  'https://t.me/newsedition',
  'https://x.com/NewsEdition_1',
  'https://www.facebook.com/newsedition/',
  'https://www.instagram.com/news_edition1',
  'https://www.youtube.com/@newsedition1',
]

/** Whitespace-normalise and cut at a word boundary with an ellipsis. */
export function clip(text: string | null | undefined, max: number): string {
  const t = String(text ?? '').replace(/\s+/g, ' ').trim()
  if (t.length <= max) return t
  const cut = t.slice(0, max - 1)
  const at = cut.lastIndexOf(' ')
  return cut.slice(0, at > max - 20 ? at : max - 1).replace(/[,:;\- ]+$/, '') + '…'
}

/** Plain text from article HTML (for description fallbacks). */
export function htmlToText(html: string | null | undefined): string {
  return String(html ?? '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim()
}

/**
 * Display name of an author: "amit gautam" -> "Amit Gautam", "GAURAV" -> "Gaurav" (an all-capitals name reads as
 * shouting in a byline). In an all-capitals name, words of up to 3 letters stay as they are ("MS", "PK" initials).
 * Mixed-case names are left alone. The author URL slug is built from the raw name, so it does not change.
 */
export function cleanName(name: string | null | undefined): string {
  const n = String(name ?? '').trim()
  if (!n) return n
  if (n === n.toLowerCase()) return n.replace(/\b\p{L}/gu, (c) => c.toUpperCase())
  const letters = n.replace(/[^\p{L}]/gu, '')
  if (letters.length >= 4 && n === n.toUpperCase()) {
    return n.replace(/\p{L}+/gu, (w) => (w.length <= 3 ? w : w.charAt(0) + w.slice(1).toLowerCase()))
  }
  return n
}

/** Same URL shape as before: /author/{id}/{name-slug}. The slug comes from the raw name, because the page canonical-redirects on it. */
export function authorPath(author: { id: string; name: string }): string {
  return `/author/${author.id}/${slugify(author.name)}`
}

/** Public job title for an author, from the account role. Used on the article author box and the author page. */
export function authorRoleLabel(role: string | null | undefined): string {
  return role === 'owner' ? 'Editor-in-Chief' : role === 'admin' ? 'Editor' : 'Contributor'
}

/** Category <title>: avoids "Haryana News News" when the category name already ends in "News". */
export function categoryTitle(name: string, page = 1): string {
  const base = /\bnews$/i.test(name.trim()) ? `${name.trim()} Today` : `${name.trim()} News Today`
  return page > 1 ? `${base} – Page ${page}` : base
}

export function categoryDescription(name: string, description?: string | null): string {
  const d = clip(description, 155)
  if (d) return d
  // "Haryana News" -> "Latest Haryana News today", not "Latest Haryana News news today".
  const label = /\bnews$/i.test(name.trim()) ? name.trim() : `${name.trim()} news`
  return `Latest ${label} today: top stories, updates and analysis from NewsEdition.`
}

// A headline cannot end on one of these: a title cut after them reads as broken ("... dozens injured in").
const DANGLING_END = new Set([
  'a', 'an', 'the', 'and', 'or', 'but', 'nor', 'of', 'in', 'on', 'at', 'to', 'for', 'with', 'by', 'from', 'as',
  'into', 'onto', 'over', 'after', 'before', 'amid', 'against', 'about', 'via', 'than', 'vs', 'during', 'between',
  'among', 'despite', 'while', 'its', 'their', 'his', 'her', 'our', 'your', 'is', 'are', 'was', 'were', 'be', 'has',
  'have', 'had', 'will', 'would', 'can', 'could', 'may', 'might',
])

function titleWords(s: string): string[] {
  return s.toLowerCase().split(/\s+/).map((w) => w.replace(/^[^\p{L}\p{N}$₹]+|[^\p{L}\p{N}%]+$/gu, '')).filter(Boolean)
}

/** Same word, ignoring a plural ending: "chip" / "chips", "tax" / "taxes". */
function sameWord(a: string, b: string): boolean {
  return a === b || `${a}s` === b || `${b}s` === a || `${a}es` === b || `${b}es` === a
}

/**
 * True when a stored SEO title looks cut mid-phrase: it ends with "…", on a word like "in" / "and" / "after",
 * or (when it is near the 60-character cut) on a word the headline continues after ("... after historic" for
 * "... after historic debut", "... global chip" for a headline with "chips" before its last word). The news
 * pipeline trims SEO titles to 60 characters at a word, which can leave these.
 */
export function seoTitleLooksCut(seoTitle: string, headline: string): boolean {
  const s = seoTitle.replace(/\s+/g, ' ').trim()
  if (!s) return false
  if (/(…|\.\.\.)$/.test(s)) return true
  if (/[.!?"'”’)]$/.test(s)) return false
  const words = titleWords(s)
  const last = words[words.length - 1]
  if (!last) return false
  if (DANGLING_END.has(last)) return true
  if (s.length < 55) return false
  const h = titleWords(headline)
  if (h.length <= words.length) return false
  // The headline's last use of that word must have more words after it.
  for (let i = h.length - 1; i >= 0; i--) if (sameWord(h[i], last)) return i < h.length - 1
  return false
}

/** Drops trailing punctuation and dangling words ("... dozens injured in" -> "... dozens injured"). */
function dropDanglingEnd(text: string): string {
  let t = text.replace(/[\s,;:\-–—&|/]+$/, '')
  for (let i = 0; i < 4; i++) {
    const m = t.match(/^(.*\S)\s+(\S+)$/)
    if (!m || !DANGLING_END.has(titleWords(m[2])[0] ?? '')) break
    t = m[1].replace(/[\s,;:\-–—&|/]+$/, '')
  }
  return t
}

// Longest <title> / og:title text. The pipeline blocks headlines over 90 characters (lib/news/quality.ts), so a
// headline used as the title is never cut: Google shortens long titles in its results itself, and a title that
// we cut ourselves ("... in Jharkhand's…") loses its last words for search and for share cards.
export const TITLE_MAX = 90

/**
 * Text for an article's <title>, og:title and twitter:title. The SEO title is used unless it looks cut
 * mid-phrase; then the full headline is used when it is at most `max` characters (Google shortens long titles
 * itself with an ellipsis, which reads better than a title that ends on "in"), else the headline is shortened
 * at a word with an ellipsis.
 */
export function articleTitleText(seoTitle: string | null | undefined, headline: string, max = TITLE_MAX): string {
  const h = String(headline ?? '').replace(/\s+/g, ' ').trim()
  const s = String(seoTitle ?? '').replace(/\s+/g, ' ').trim()
  if (s && !seoTitleLooksCut(s, h)) return s
  if (!h) return dropDanglingEnd(s.replace(/(…|\.\.\.)$/, ''))
  if (h.length <= max) return h
  const cut = h.slice(0, max - 1)
  const at = cut.lastIndexOf(' ')
  return `${dropDanglingEnd(at > max * 0.6 ? cut.slice(0, at) : cut)}…`
}

/** Article <title> field. Short titles take the " | NewsEdition" suffix from the layout template; longer ones opt out of it. */
export function articleTitleField(text: string): string | { absolute: string } {
  const t = clip(text, TITLE_MAX)
  return t.length <= 45 ? t : { absolute: t }
}

export function articleDescription(opts: { seoDescription?: string | null; excerpt?: string | null; content?: string | null }): string {
  return clip(opts.seoDescription || opts.excerpt || htmlToText(opts.content), 155)
}

/** True when an article was edited meaningfully after publication (ignores the few seconds between publish and first save). */
export function wasUpdated(publishedAt?: Date | null, updatedAt?: Date | null, minGapMinutes = 10): boolean {
  if (!publishedAt || !updatedAt) return false
  return updatedAt.getTime() - publishedAt.getTime() > minGapMinutes * 60_000
}

/** Page number from a `?page=` value: a whole number from 1 up; anything else ("abc", "0", "-2", "2.5") is read as page 1 or rounded down. */
export function pageParam(raw: string | string[] | null | undefined): number {
  const n = Math.floor(Number(Array.isArray(raw) ? raw[0] : raw))
  return Number.isFinite(n) && n > 1 ? Math.min(n, 10_000) : 1
}

/** URL of page `page` of a paginated list: page 1 is the bare URL (its canonical), later pages add `?page=N`. */
export function pagedUrl(url: string, page: number): string {
  return page > 1 ? `${url}?page=${page}` : url
}

/** Canonical + RSS discovery link. Pages that set `alternates` replace the layout's, so every page must include `types`. */
export function pageAlternates(canonical: string) {
  return { canonical, types: { 'application/rss+xml': `${siteUrl}${FEED_PATH}` } }
}

// ─── JSON-LD ────────────────────────────────────────────────────────────────

export function organizationJsonLd() {
  return {
    '@context': 'https://schema.org',
    '@type': 'NewsMediaOrganization',
    '@id': `${siteUrl}/#organization`,
    name: SITE_NAME,
    url: siteUrl,
    logo: { '@type': 'ImageObject', url: LOGO.url, width: LOGO.width, height: LOGO.height },
    foundingDate: '2024',
    founder: { '@type': 'Person', name: 'Amit Gautam' },
    sameAs: SAME_AS,
    publishingPrinciples: `${siteUrl}/editorial-policy`,
    ethicsPolicy: `${siteUrl}/editorial-policy`,
    correctionsPolicy: `${siteUrl}/corrections`,
    // Entity facts for AI answer engines and Google: who the publisher is, where it reports and how to reach it.
    areaServed: { '@type': 'Country', name: 'India' },
    contactPoint: {
      '@type': 'ContactPoint',
      contactType: 'editorial',
      url: `${siteUrl}/contact`,
      areaServed: 'IN',
      availableLanguage: 'English',
    },
  }
}

/** Full publisher object for article pages (Google reads each page on its own, so an @id reference alone is not enough). */
export function publisherJsonLd() {
  return {
    '@type': 'NewsMediaOrganization',
    '@id': `${siteUrl}/#organization`,
    name: SITE_NAME,
    url: siteUrl,
    logo: { '@type': 'ImageObject', url: LOGO.url, width: LOGO.width, height: LOGO.height },
  }
}

/** Number of words in article HTML (tags removed). Used for the NewsArticle `wordCount`. */
export function wordCountOf(html: string | null | undefined): number {
  const text = htmlToText(html)
  return text ? text.split(' ').length : 0
}

function codePoint(n: number): string {
  return Number.isFinite(n) && n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : ''
}

/** Turns HTML entities (&#39; &quot; &amp; ...) back into characters, for text that goes into JSON-LD. */
function decodeEntities(s: string): string {
  return s
    .replace(/&#x([0-9a-f]+);/gi, (_, h: string) => codePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d: string) => codePoint(parseInt(d, 10)))
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
}

/**
 * The links an article cites: the "Further reading" list and the "Source:" line of its sources block
 * (the cover image credit is not a citation of a fact). Links to this site are left out. Used for the
 * NewsArticle `citation`, so a machine reader sees what the story is based on.
 */
export function sourceCitations(sourcesHtml: string | null | undefined, max = 8): { url: string; name: string }[] {
  const html = String(sourcesHtml ?? '')
  const parts: string[] = []
  const further = html.match(/<h2>\s*Further reading\s*<\/h2>\s*<ul>((?:(?!<\/ul>)[\s\S])*)<\/ul>/i)
  if (further) parts.push(further[1])
  const source = html.match(/<p>\s*<strong>\s*Source:\s*<\/strong>((?:(?!<\/p>)[\s\S])*)<\/p>/i)
  if (source) parts.push(source[1])

  const host = new URL(siteUrl).hostname
  const seen = new Set<string>()
  const out: { url: string; name: string }[] = []
  for (const part of parts) {
    for (const m of part.matchAll(/<a\s[^>]*href="(https?:\/\/[^"]+)"[^>]*>([\s\S]*?)<\/a>/gi)) {
      let u: URL
      try {
        u = new URL(m[1].replace(/&amp;/g, '&'))
      } catch {
        continue
      }
      if (u.hostname === host || u.hostname.endsWith(`.${host}`)) continue
      if (seen.has(u.href)) continue
      seen.add(u.href)
      out.push({ url: u.href, name: clip(decodeEntities(htmlToText(m[2])), 120) || u.hostname })
      if (out.length >= max) return out
    }
  }
  return out
}

export interface ArticleLdInput {
  slug: string
  title: string
  excerpt?: string | null
  coverImage?: string | null
  coverImageAlt?: string | null
  publishedAt?: Date | null
  updatedAt?: Date | null
  tags?: string[] | null
  category?: { name: string } | null
  author?: { id: string; name: string } | null
  wordCount?: number
  citations?: { url: string; name: string }[]
}

export function newsArticleJsonLd(a: ArticleLdInput) {
  const url = `${siteUrl}/article/${a.slug}`
  const published = a.publishedAt?.toISOString()
  return {
    '@context': 'https://schema.org',
    '@type': 'NewsArticle',
    '@id': `${url}#article`,
    headline: clip(a.title, 110),
    description: clip(a.excerpt, 200),
    image: a.coverImage
      ? [{ '@type': 'ImageObject', url: a.coverImage, caption: a.coverImageAlt || a.title }]
      : [],
    datePublished: published,
    // updatedAt only moves when the article is edited through the admin API.
    dateModified: (a.updatedAt ?? a.publishedAt)?.toISOString() ?? published,
    inLanguage: SITE_LANGUAGE,
    isAccessibleForFree: true,
    author: a.author
      ? [{
          '@type': 'Person',
          // Same @id as the Person on the author page, so the article and the author are one entity.
          '@id': `${siteUrl}${authorPath(a.author)}#person`,
          name: cleanName(a.author.name),
          url: `${siteUrl}${authorPath(a.author)}`,
        }]
      : [{ '@type': 'Organization', name: SITE_NAME, url: siteUrl }],
    publisher: publisherJsonLd(),
    mainEntityOfPage: { '@type': 'WebPage', '@id': url },
    url,
    keywords: a.tags?.join(', '),
    articleSection: a.category?.name,
    ...(a.wordCount ? { wordCount: a.wordCount } : {}),
    ...(a.citations?.length
      ? { citation: a.citations.map((c) => ({ '@type': 'CreativeWork', name: c.name, url: c.url })) }
      : {}),
  }
}

export function breadcrumbJsonLd(items: { name: string; url: string }[]) {
  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: items.map((it, i) => ({ '@type': 'ListItem', position: i + 1, name: it.name, item: it.url })),
  }
}

// Query parameters added by an app's share button (Instagram igsh, Facebook rdid / share_url / mibextid, YouTube si,
// utm_*): they say who shared the link, not whose profile it is.
const SHARE_PARAMS = new Set(['igsh', 'igshid', 'rdid', 'share_url', 'mibextid', 'fbclid', 'gclid', 'si', 'ref_src', 'gwpx'])
// On X the share button adds ?s=..&t=..
const X_SHARE_PARAMS = new Set(['s', 't'])
// Links that open an invite, a share dialog or a post composer instead of a profile.
const NOT_A_PROFILE = /\/(invites?|share|sharer(\.php)?|intent)(\/|$)/i

/**
 * Profile links for a Person's `sameAs`, as pasted by the author in their profile: share-tracking parameters and
 * the "#" end are removed ("facebook.com/sanjay.kum.528?rdid=..&share_url=..#" -> "facebook.com/sanjay.kum.528"),
 * invite and share links are left out (instagram.com/invites/contact/?.. is not a profile), and so are links to this
 * site (an author page is the Person's own `url`); duplicates dropped.
 * Parameters that identify a profile (facebook.com/profile.php?id=..) are kept.
 */
export function profileUrls(urls: (string | null | undefined)[]): string[] {
  const ownHost = new URL(siteUrl).hostname
  const out: string[] = []
  for (const raw of urls) {
    let u: URL
    try {
      u = new URL(String(raw ?? '').trim())
    } catch {
      continue
    }
    if (u.protocol !== 'https:' && u.protocol !== 'http:') continue
    if (NOT_A_PROFILE.test(u.pathname)) continue
    // A link back to this site (an author who entered their own author page as "website") is the Person's `url`,
    // not another profile of them.
    if (u.hostname === ownHost || u.hostname.endsWith(`.${ownHost}`)) continue
    const isX = /(^|\.)(x|twitter)\.com$/i.test(u.hostname)
    for (const key of [...u.searchParams.keys()]) {
      const k = key.toLowerCase()
      if (k.startsWith('utm_') || SHARE_PARAMS.has(k) || (isX && X_SHARE_PARAMS.has(k))) u.searchParams.delete(key)
    }
    u.hash = ''
    const href = u.href.replace(/\?$/, '')
    if (!out.includes(href)) out.push(href)
  }
  return out
}
