// Shared SEO helpers: one place for site identity, title/description rules and
// JSON-LD builders, so home / category / article / author pages stay consistent.
// Pure functions only (no DB, no Next imports) so they are easy to unit-test.

import { slugify } from './utils'
import { isDeskByline, isGenericAccountName, STAFF_BYLINE } from './authors'
import { mediaBase, shareImageUrl } from './media/keys'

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

// NewsEdition's own profiles only (owner-confirmed list, 23 Dec 2026). Keep in step with the footer,
// About and Contact pages. facebook.com/newsedition is someone else's page, so the Page is linked by its id.
export const SAME_AS = [
  'https://newsedition.medium.com',
  'https://t.me/newsedition',
  'https://x.com/NewsEdition_1',
  'https://www.facebook.com/profile.php?id=61574145775907',
  'https://www.instagram.com/newseditionofficial',
  'https://www.youtube.com/@NewsEdition1',
  'https://www.linkedin.com/company/newsedition-in/',
]

/** Whitespace-normalise and cut at a word boundary with an ellipsis. */
export function clip(text: string | null | undefined, max: number): string {
  const t = String(text ?? '').replace(/\s+/g, ' ').trim()
  if (t.length <= max) return t
  const cut = t.slice(0, max - 1)
  const at = cut.lastIndexOf(' ')
  return cut.slice(0, at > max - 20 ? at : max - 1).replace(/[,:;\- ]+$/, '') + '…'
}

// Meta descriptions: Google shows about 155 characters. A description shorter than DESC_MIN says too little.
export const DESC_MAX = 155
const DESC_MIN = 70
// A complete sentence that runs a little long beats one cut off in the middle ("... before the next…").
export const DESC_SOFT_MAX = 200
// A stored description under this length is thin ("Retail inflation rose to 6.17% in November, driven by soaring food prices."):
// a fuller complete text from the excerpt is used when there is one.
export const DESC_THIN = 90
const CUT_END = /\s*(…|\.\.\.)$/

/** True when a text ends with "…" or "...", i.e. it was cut somewhere upstream (the pipeline trims SEO descriptions this way). */
function looksCut(text: string): boolean {
  return CUT_END.test(text)
}

function oneLine(text: string | null | undefined): string {
  return String(text ?? '').replace(/\s+/g, ' ').trim()
}

// Words after which a full stop does not end a sentence ("Mr. Modi", "Rs. 500", "Dr. Kaul").
const NO_SENTENCE_END = new Set([
  'mr', 'mrs', 'ms', 'dr', 'st', 'rs', 'no', 'nos', 'vs', 'jr', 'sr', 'prof', 'gen', 'lt', 'col', 'capt', 'sgt',
  'inc', 'ltd', 'co', 'corp', 'govt', 'dept', 'hon', 'sh', 'smt', 'approx',
])

/**
 * The longest run of whole sentences from the start of `text` that fits in `max` characters, or '' when even the
 * first sentence is longer, or the result is shorter than `min`. Initials and abbreviations ("U.S.", "J.", "Dr.")
 * do not end a sentence, and neither does a decimal point ("13.5").
 */
export function wholeSentences(text: string | null | undefined, max: number, min = 0): string {
  const t = oneLine(text)
  let best = ''
  const end = /[.!?]["'”’)]?(?=\s|$)/g
  for (let m = end.exec(t); m; m = end.exec(t)) {
    const stop = m.index + m[0].length
    if (stop > max) break
    if (m[0][0] === '.') {
      const word = (t.slice(0, m.index).match(/(\S+)$/)?.[1] ?? '').replace(/^[^\p{L}\p{N}]+/u, '')
      if (NO_SENTENCE_END.has(word.toLowerCase()) || /^(\p{L}\.)*\p{L}$/u.test(word)) continue
    }
    best = t.slice(0, stop)
  }
  return best.length >= min ? best : ''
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
  // A login name such as "Admin" is not a byline (old articles were published under it): show the staff byline.
  if (isGenericAccountName(n)) return STAFF_BYLINE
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

/** The site's Editor-in-Chief (About page, Editorial Policy). Only this staff account carries the title. */
export const EDITOR_IN_CHIEF = 'Amit Gautam'

/**
 * Public job title for an author. The site has several owner accounts (logins with full access), so the owner role
 * alone no longer means "Editor-in-Chief" (Dec 2026: three accounts showed it on /team): the title goes to the staff
 * account (owner or admin) named EDITOR_IN_CHIEF, other staff are "Editor", everyone else "Contributor".
 * Used on the article author box, the author page and /team.
 */
export function authorRoleLabel(role: string | null | undefined, name?: string | null): string {
  const staff = role === 'owner' || role === 'admin'
  if (!staff) return 'Contributor'
  const n = String(name ?? '').trim().replace(/\s+/g, ' ').toLowerCase()
  return n === EDITOR_IN_CHIEF.toLowerCase() ? 'Editor-in-Chief' : 'Editor'
}

/** Category <title>: avoids "Haryana News News" when the category name already ends in "News". */
export function categoryTitle(name: string, page = 1): string {
  const base = /\bnews$/i.test(name.trim()) ? `${name.trim()} Today` : `${name.trim()} News Today`
  return page > 1 ? `${base} – Page ${page}` : base
}

// What each known section carries, one honest line each. Used by /llms.txt and by category meta descriptions.
export const SECTION_TOPICS: Record<string, string> = {
  india: 'national news and updates',
  world: 'international news and its impact on India',
  politics: 'parties, Parliament, elections and policy',
  business: 'markets, economy, companies and startups',
  entertainment: 'film, television and culture',
  sports: 'cricket, football and other sport, with results, tournaments and players',
  technology: 'AI, software, devices, cybersecurity and technology companies',
  governance: 'government decisions, schemes and administration',
  state: 'news from Indian states',
  'haryana-news': 'local news from Haryana',
  'uttar-pradesh-news': 'news from Uttar Pradesh: Lucknow, Noida, Kanpur, Varanasi and every district',
  'delhi-news': 'news from Delhi: government, police, courts, civic bodies, metro, traffic and air quality',
  'maharashtra-news': 'news from Maharashtra: Mumbai, Pune, Nagpur, Thane and every district',
  'karnataka-news': 'news from Karnataka: Bengaluru, Mysuru, Mangaluru, Hubballi and every district',
  'tamil-nadu-news': 'news from Tamil Nadu: Chennai, Coimbatore, Madurai, Tiruchirappalli and every district',
  'kerala-news': 'news from Kerala: Thiruvananthapuram, Kochi, Kozhikode, Thrissur and every district',
}

// A category description from the admin panel shorter than this ("Latest world news and updates") says too little.
const CATEGORY_DESC_MIN = 50

/**
 * Category meta description: the admin-panel description when it fits (50 to 155 characters), else its first whole
 * sentences when they fit, else a sentence built from the section's topics. A long description is never cut
 * mid-sentence ("... News Edition brings…"), and neither is the topics sentence. The full description is still shown on
 * the page itself.
 */
export function categoryDescription(name: string, description?: string | null, slug?: string | null): string {
  const d = oneLine(description)
  if (d.length >= CATEGORY_DESC_MIN && d.length <= DESC_MAX && !looksCut(d)) return d
  const whole = wholeSentences(d.replace(CUT_END, ''), DESC_MAX, CATEGORY_DESC_MIN)
  if (whole) return whole
  // "Haryana News" -> "Latest Haryana News today", not "Latest Haryana News news today".
  const label = /\bnews$/i.test(name.trim()) ? name.trim() : `${name.trim()} news`
  const topics = slug ? SECTION_TOPICS[slug] : undefined
  if (topics) {
    // "news from Uttar Pradesh: Lucknow, Noida, ..." names the section twice after "Latest Uttar Pradesh news", and the
    // whole line ran to 170 characters, so it was cut ("... with new stories through…", live 27 Dec 2026). The places
    // alone are used then, and a line that still does not fit drops its tail instead of being cut mid-sentence.
    const places = topics.match(/^news from [^:]+:\s*(.+)$/i)?.[1]
    const lines = [places, topics].filter((t): t is string => !!t).flatMap((t) => [
      `Latest ${label} today on NewsEdition: ${t}, with new stories through the day.`,
      `Latest ${label} today on NewsEdition: ${t}.`,
    ])
    const fit = lines.find((l) => l.length <= DESC_MAX)
    if (fit) return fit
  }
  return `Latest ${label} today: top stories, updates and analysis from NewsEdition.`
}

/**
 * Author page meta description: the bio when it fits, else its whole first sentences (50 characters or more),
 * else a plain line naming the author. A long bio is never cut mid-sentence ("... and do something…").
 */
export function authorDescription(name: string, bio?: string | null): string {
  const b = oneLine(bio)
  if (b && b.length <= DESC_MAX && !looksCut(b)) return b
  return (
    wholeSentences(b.replace(CUT_END, ''), DESC_MAX, 50) ||
    `Read all articles published by ${name} on NewsEdition: latest news, analysis and reports.`
  )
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
  // A possessive needs the noun after it: "Big cat sighting: No evidence found in Lucknow’s" (live 27 Dec 2026, headline
  // "... in Lucknow’s Faizullaganj After 40-Hour Search").
  if (/\p{L}['’]s$/u.test(s)) return true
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

/**
 * Article meta description (also og:description and twitter:description). The stored SEO description when it is
 * complete and fits. The news pipeline cuts longer ones at 155 characters with "…" ("... the future of the
 * Pawar…"), so then, in order: its whole sentences, the excerpt when it is one complete text that fits, the
 * excerpt's whole sentences, the article's first sentences, the same two up to DESC_SOFT_MAX (a long whole
 * sentence rather than a cut one, 15 Dec 2026: "... updated inspection before the next…"), and only last a
 * description cut at a word. A thin stored description (under DESC_THIN), complete or the first sentence of a
 * cut one, is replaced by one of those when it is clearly fuller.
 */
export function articleDescription(opts: { seoDescription?: string | null; excerpt?: string | null; content?: string | null }): string {
  const seo = oneLine(opts.seoDescription)
  const seoComplete = !!seo && !looksCut(seo) && seo.length <= DESC_MAX
  // What the stored description gives: itself when complete, else the whole sentences inside the cut one. When the
  // first sentence of a cut description is short ("RBI ai guidance ... is voluntary, not compulsory." 70 characters,
  // 15 Dec 2026) it is as thin as a thin complete one, so it must not end the search either.
  const stored = seoComplete ? seo : wholeSentences(seo.replace(CUT_END, ''), DESC_MAX, DESC_MIN)
  if (stored.length >= DESC_THIN) return stored
  const excerpt = oneLine(opts.excerpt)
  const excerptWhole = !!excerpt && !looksCut(excerpt) && excerpt.length <= DESC_MAX
  // Articles without an SEO description (written by hand) keep their short excerpt as before.
  if (!seo && excerptWhole) return excerpt
  const body = htmlToText(opts.content)
  const endsSentence = (t: string) => /[.!?]["'”’)]?$/.test(t)
  const wholeExcerpt = (max: number) => (excerpt && !looksCut(excerpt) && excerpt.length <= max && endsSentence(excerpt) ? excerpt : '')
  const better =
    wholeExcerpt(DESC_MAX) ||
    wholeSentences(excerpt, DESC_MAX, DESC_MIN) ||
    wholeSentences(body, DESC_MAX, DESC_MIN) ||
    wholeExcerpt(DESC_SOFT_MAX) ||
    wholeSentences(excerpt, DESC_SOFT_MAX, DESC_MIN) ||
    wholeSentences(body, DESC_SOFT_MAX, DESC_MIN)
  if (stored) return better.length >= stored.length + 20 ? better : stored
  return better || clip(seo || excerpt || body, DESC_MAX)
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

/**
 * Metadata for a static public page (About, Team, Contact, the policies). The root layout's `openGraph` and `twitter`
 * blocks describe the home page, and a page that sets only `title` and `description` inherits them: until 27 Dec 2026
 * a share of /about or /editorial-policy showed the home page's card ("NewsEdition — Breaking News, Latest Updates")
 * and its og:url pointed at the home page, so Facebook and LinkedIn treated it as a share of the home page. Each page
 * now names itself, keeps siteName and locale (a page's `openGraph` replaces the layout's whole block) and lists the
 * share image again. A description over 155 characters gives way to its whole first sentences.
 */
export function staticPageMetadata(title: string, description: string, path: string) {
  const url = `${siteUrl}${path}`
  const d = oneLine(description)
  const desc = d.length <= DESC_MAX ? d : wholeSentences(d, DESC_MAX, 50) || clip(d, DESC_MAX)
  const shareTitle = `${title} | ${SITE_NAME}`
  return {
    title,
    description: desc,
    alternates: pageAlternates(url),
    openGraph: {
      type: 'website' as const, url, siteName: SITE_NAME, locale: SITE_LOCALE, title: shareTitle, description: desc,
      images: [DEFAULT_OG_IMAGE],
    },
    twitter: {
      card: 'summary_large_image' as const, site: TWITTER_HANDLE, title: shareTitle, description: desc,
      images: [DEFAULT_OG_IMAGE.url],
    },
  }
}

// ─── JSON-LD ────────────────────────────────────────────────────────────────

// Office and phone exactly as the Contact, Grievance and Privacy pages print them (seoEntity.test.ts compares them),
// so the structured data, the page and any directory listing say the same thing.
export const PUBLISHER_ADDRESS = {
  streetAddress: 'Studio No. 8, 1st Floor, H Block 183, Sector-63',
  addressLocality: 'Noida',
  addressRegion: 'Uttar Pradesh',
  postalCode: '201301',
  addressCountry: 'IN',
}
export const PUBLISHER_PHONE = '+91 92206 36200'
export const PUBLISHER_EMAIL = 'editor@newsedition.in'
// Same number on WhatsApp (click-to-chat; the reader starts the chat).
export const PUBLISHER_WHATSAPP_URL = 'https://wa.me/919220636200'

// What the site reports on: its sections (SECTION_TOPICS above), written as topics for entity data.
export const PUBLISHER_KNOWS_ABOUT = [
  'India news', 'World news', 'Politics', 'Business', 'Entertainment', 'Sports', 'Technology', 'Governance', 'Haryana news',
]

export function organizationJsonLd() {
  return {
    '@context': 'https://schema.org',
    '@type': 'NewsMediaOrganization',
    '@id': `${siteUrl}/#organization`,
    name: SITE_NAME,
    // Readers and AI answer engines write the name both ways ("NewsEdition", "News Edition", the domain).
    alternateName: ['News Edition', new URL(siteUrl).hostname],
    url: siteUrl,
    logo: { '@type': 'ImageObject', url: LOGO.url, width: LOGO.width, height: LOGO.height },
    foundingDate: '2024',
    // The About page names Amit Gautam as founder and Editor-in-Chief. The @id is anchored on the About page.
    founder: {
      '@type': 'Person',
      '@id': FOUNDER_ID,
      name: EDITOR_IN_CHIEF,
      jobTitle: 'Founder and Editor-in-Chief',
      url: `${siteUrl}/about`,
    },
    sameAs: SAME_AS,
    publishingPrinciples: `${siteUrl}/editorial-policy`,
    ethicsPolicy: `${siteUrl}/editorial-policy`,
    correctionsPolicy: `${siteUrl}/corrections`,
    // Entity facts for AI answer engines and Google: who the publisher is, where it reports and how to reach it.
    address: { '@type': 'PostalAddress', ...PUBLISHER_ADDRESS },
    areaServed: [
      { '@type': 'Country', name: 'India' },
      { '@type': 'AdministrativeArea', name: 'Haryana', containedInPlace: { '@type': 'Country', name: 'India' } },
    ],
    knowsLanguage: SITE_LANGUAGE,
    knowsAbout: PUBLISHER_KNOWS_ABOUT,
    contactPoint: {
      '@type': 'ContactPoint',
      contactType: 'editorial',
      url: `${siteUrl}/contact`,
      telephone: PUBLISHER_PHONE,
      email: PUBLISHER_EMAIL,
      areaServed: 'IN',
      availableLanguage: 'English',
    },
  }
}

/** `@id` of the founder (Organization.founder on the home page). The About page defines this Person. */
export const FOUNDER_ID = `${siteUrl}/about#founder`

/** Meta description of the About page: one complete sentence, under DESC_MAX, with the founder and what the site covers. */
export const ABOUT_DESCRIPTION =
  'NewsEdition is an independent Indian digital news platform founded in 2024 by Amit Gautam, covering politics, business and the stories that shape India.'

/**
 * Structured data of the About page (weekly SEO run, 20 Dec 2026: the page had none, so the founder @id that the
 * home page points to was defined nowhere). One graph: the AboutPage, the publisher, and the founder as a Person
 * who works for it. `founderProfileUrl` is his author page on this site (his articles), when the account is found;
 * it is linked with sameAs so the founder and the article author are read as one person.
 */
export function aboutPageJsonLd(founderProfileUrl?: string | null) {
  const orgId = `${siteUrl}/#organization`
  // Inside a @graph the nodes share the graph's @context.
  const organization: Record<string, unknown> = { ...organizationJsonLd() }
  delete organization['@context']
  return {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'AboutPage',
        '@id': `${siteUrl}/about#webpage`,
        url: `${siteUrl}/about`,
        name: `About ${SITE_NAME}`,
        description: ABOUT_DESCRIPTION,
        inLanguage: SITE_LANGUAGE,
        isPartOf: { '@id': `${siteUrl}/#website` },
        about: { '@id': orgId },
        mainEntity: { '@id': orgId },
      },
      organization,
      {
        '@type': 'Person',
        '@id': FOUNDER_ID,
        name: EDITOR_IN_CHIEF,
        jobTitle: 'Founder and Editor-in-Chief',
        url: `${siteUrl}/about`,
        worksFor: { '@id': orgId },
        ...(founderProfileUrl ? { sameAs: [founderProfileUrl] } : {}),
      },
    ],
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
  category?: { name: string; slug?: string | null } | null
  author?: { id: string; name: string } | null
  wordCount?: number
  citations?: { url: string; name: string }[]
}

// Parts of an article page that read well aloud (voice assistants, AI answer engines): the headline and the
// summary under it. The article page marks both with this attribute; a CSS-module class name cannot be used
// because its name is generated at build time.
export const SPEAKABLE_ATTR = 'data-speakable'
export const SPEAKABLE_SELECTORS = [`h1[${SPEAKABLE_ATTR}]`, `p[${SPEAKABLE_ATTR}]`]

// Category slug -> the place its stories are about. Only sections that are about one place are listed
// (CLAUDE.md: "Haryana News" is local Haryana news); national sections have none.
const SECTION_PLACES: Record<string, { name: string; type: 'AdministrativeArea' }> = {
  'haryana-news': { name: 'Haryana', type: 'AdministrativeArea' },
  'uttar-pradesh-news': { name: 'Uttar Pradesh', type: 'AdministrativeArea' },
  'delhi-news': { name: 'Delhi', type: 'AdministrativeArea' },
  'maharashtra-news': { name: 'Maharashtra', type: 'AdministrativeArea' },
  'karnataka-news': { name: 'Karnataka', type: 'AdministrativeArea' },
  'tamil-nadu-news': { name: 'Tamil Nadu', type: 'AdministrativeArea' },
  'kerala-news': { name: 'Kerala', type: 'AdministrativeArea' },
}

// Haryana's 22 districts by their headquarters town (spellings readers and reports use), plus Chandigarh, the
// state capital, which is a Union Territory and not part of Haryana. Used to name the town a Haryana News story is
// about (Local SEO, weekly SEO run 20 Dec 2026). The town is matched in the headline first, then in the summary.
const HARYANA_TOWNS: { name: string; rx: RegExp }[] = [
  { name: 'Gurugram', rx: /\b(gurugram|gurgaon)\b/i },
  { name: 'Faridabad', rx: /\bfaridabad\b/i },
  { name: 'Rohtak', rx: /\brohtak\b/i },
  { name: 'Hisar', rx: /\bhiss?ar\b/i },
  { name: 'Karnal', rx: /\bkarnal\b/i },
  { name: 'Panipat', rx: /\bpanipat\b/i },
  { name: 'Ambala', rx: /\bambala\b/i },
  { name: 'Sonipat', rx: /\bsone?pat\b/i },
  { name: 'Yamunanagar', rx: /\byamuna ?nagar\b/i },
  { name: 'Kurukshetra', rx: /\bkurukshetra\b/i },
  { name: 'Kaithal', rx: /\bkaithal\b/i },
  { name: 'Jind', rx: /\bjind\b/i },
  { name: 'Sirsa', rx: /\bsirsa\b/i },
  { name: 'Fatehabad', rx: /\bfatehabad\b/i },
  { name: 'Bhiwani', rx: /\bbhiwani\b/i },
  { name: 'Charkhi Dadri', rx: /\bcharkhi dadri\b/i },
  { name: 'Narnaul', rx: /\b(narnaul|mahendragarh)\b/i },
  { name: 'Rewari', rx: /\brewari\b/i },
  { name: 'Jhajjar', rx: /\bjhajjar\b/i },
  { name: 'Palwal', rx: /\bpalwal\b/i },
  { name: 'Nuh', rx: /\b(nuh|mewat)\b/i },
  { name: 'Panchkula', rx: /\bpanchkula\b/i },
]

const INDIA = { '@type': 'Country', name: 'India' }
const HARYANA = { '@type': 'AdministrativeArea', name: 'Haryana', containedInPlace: INDIA }

/** First town of Haryana (or Chandigarh) named in the texts, searched in order (headline, then summary). */
export function haryanaTownIn(...texts: (string | null | undefined)[]): { name: string; inHaryana: boolean } | null {
  for (const text of texts) {
    if (!text) continue
    let best: { name: string; inHaryana: boolean; at: number } | null = null
    for (const t of HARYANA_TOWNS) {
      const m = t.rx.exec(text)
      if (m && (!best || m.index < best.at)) best = { name: t.name, inHaryana: true, at: m.index }
    }
    const c = /\bchandigarh\b/i.exec(text)
    if (c && (!best || c.index < best.at)) best = { name: 'Chandigarh', inHaryana: false, at: c.index }
    if (best) return { name: best.name, inHaryana: best.inHaryana }
  }
  return null
}

/**
 * `contentLocation` of an article of a place-specific section (Haryana News), else nothing. When the headline or
 * summary names a Haryana district town, the place is that town inside Haryana (Chandigarh is listed as its own
 * city in India: it is a Union Territory); otherwise the state.
 */
export function contentLocationFor(categorySlug: string | null | undefined, ...texts: (string | null | undefined)[]) {
  const place = categorySlug ? SECTION_PLACES[categorySlug] : undefined
  if (!place) return null
  if (categorySlug === 'haryana-news') {
    const town = haryanaTownIn(...texts)
    if (town) return { '@type': 'City', name: town.name, containedInPlace: town.inHaryana ? HARYANA : INDIA }
  }
  return {
    '@type': place.type,
    name: place.name,
    containedInPlace: INDIA,
  }
}

/**
 * `@id` of an author entity: `#person` for a person, `#organization` for a desk byline ("News Edition Desk").
 * The article and the author page use the same @id, so they describe one entity.
 */
export function authorEntityId(author: { id: string; name: string }): string {
  return `${siteUrl}${authorPath(author)}${isDeskByline(author.name) ? '#organization' : '#person'}`
}

/** The article's author as a JSON-LD reference: a Person, or an Organization for a desk byline. */
export function authorRefJsonLd(author: { id: string; name: string }) {
  return {
    '@type': isDeskByline(author.name) ? 'Organization' : 'Person',
    '@id': authorEntityId(author),
    name: cleanName(author.name),
    url: `${siteUrl}${authorPath(author)}`,
  }
}

/**
 * Full entity for an author page. A person is a Person who works for NewsEdition; a desk byline is an Organization
 * that is part of NewsEdition (no job title: a desk has none).
 */
export function authorProfileJsonLd(p: {
  id: string
  name: string
  image?: string | null
  description: string
  roleLabel: string
  topCategories: string[]
  sameAs: string[]
}) {
  const url = `${siteUrl}${authorPath(p)}`
  const common = {
    '@context': 'https://schema.org',
    '@id': authorEntityId(p),
    name: cleanName(p.name),
    url,
    ...(p.image && { image: { '@type': 'ImageObject', url: p.image } }),
    description: p.description,
    ...(p.topCategories.length > 0 && { knowsAbout: p.topCategories }),
    ...(p.sameAs.length > 0 && { sameAs: p.sameAs }),
  }
  if (isDeskByline(p.name)) {
    return { '@type': 'Organization', ...common, parentOrganization: publisherJsonLd() }
  }
  return { '@type': 'Person', ...common, jobTitle: p.roleLabel, worksFor: publisherJsonLd() }
}

export function newsArticleJsonLd(a: ArticleLdInput) {
  const url = `${siteUrl}/article/${a.slug}`
  const published = a.publishedAt?.toISOString()
  const location = contentLocationFor(a.category?.slug, a.title, a.excerpt)
  return {
    '@context': 'https://schema.org',
    '@type': 'NewsArticle',
    '@id': `${url}#article`,
    headline: clip(a.title, 110),
    description: clip(a.excerpt, 200),
    image: a.coverImage
      ? [{ '@type': 'ImageObject', url: shareImageUrl(a.coverImage, mediaBase()), caption: a.coverImageAlt || a.title }]
      : [],
    datePublished: published,
    // updatedAt only moves when the article is edited through the admin API.
    dateModified: (a.updatedAt ?? a.publishedAt)?.toISOString() ?? published,
    inLanguage: SITE_LANGUAGE,
    isAccessibleForFree: true,
    // Same @id as the entity on the author page, so the article and the author are one entity. A desk byline
    // ("News Edition Desk") is an Organization, not a Person.
    author: a.author
      ? [authorRefJsonLd(a.author)]
      : [{ '@type': 'Organization', name: SITE_NAME, url: siteUrl }],
    publisher: publisherJsonLd(),
    mainEntityOfPage: { '@type': 'WebPage', '@id': url },
    url,
    keywords: a.tags?.join(', '),
    articleSection: a.category?.name,
    speakable: { '@type': 'SpeakableSpecification', cssSelector: SPEAKABLE_SELECTORS },
    ...(location ? { contentLocation: location } : {}),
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
