/**
 * Trusted publishers the news automation may read from.
 *
 * Only pages on these hosts are ever fetched (this also stops the automation from being pointed
 * at arbitrary URLs). Feeds are the publishers' own public RSS feeds, so every item links to the
 * real article on the publisher's site. Wire agencies (PTI, ANI, Reuters, AP) have no public feed;
 * their copy reaches us through these publishers.
 *
 * Pure data + helpers: no server-only import, so it can be unit-tested.
 */

export interface Publisher {
  key: string
  /** Name as shown to readers and used in attribution. */
  name: string
  /** Hostnames (and their subdomains) that belong to this publisher. */
  hosts: string[]
  /**
   * Public RSS feed URLs. A feed that fails to load is skipped, never fatal. An empty list means the
   * publisher is trusted (its links count as sources and may be read) but its feed is not polled.
   */
  feeds: string[]
}

export const PUBLISHERS: Publisher[] = [
  {
    key: 'the-hindu',
    name: 'The Hindu',
    hosts: ['thehindu.com'],
    feeds: [
      'https://www.thehindu.com/news/national/feeder/default.rss',
      'https://www.thehindu.com/news/international/feeder/default.rss',
      'https://www.thehindu.com/business/feeder/default.rss',
      // State feeds for the Karnataka, Tamil Nadu and Kerala sections (24 Dec 2026). Not checked from the development
      // environment: the runtime log line "Feed not loaded" shows whether they work in production.
      'https://www.thehindu.com/news/national/karnataka/feeder/default.rss',
      'https://www.thehindu.com/news/national/tamil-nadu/feeder/default.rss',
      'https://www.thehindu.com/news/national/kerala/feeder/default.rss',
      // Sports (27 Dec 2026): no feed carried sports before, and 8 of 9 sports attempts in 24 h ended "reports could not be
      // read". Tested from a sandbox on 27 Dec 2026 (not from Vercel): NDTV and Times of India article pages answered HTTP 403
      // to our bot, while this feed loads and its articles read at 330-590 words. The skip message now says why a report was
      // not read (readReasons.ts), and the log line "Feed not loaded" shows if Vercel is refused.
      'https://www.thehindu.com/sport/feeder/default.rss',
    ],
  },
  {
    key: 'the-hindu-businessline',
    name: 'The Hindu BusinessLine',
    hosts: ['thehindubusinessline.com'],
    feeds: ['https://www.thehindubusinessline.com/?service=rss'],
  },
  {
    key: 'indian-express',
    name: 'The Indian Express',
    hosts: ['indianexpress.com'],
    feeds: [
      'https://indianexpress.com/feed/',
      // Local feed for the Haryana News category. Not loaded from the development environment (the site blocks it
      // there): the runtime log line "Feed not loaded" shows whether it works in production.
      'https://indianexpress.com/section/cities/chandigarh/feed/',
      // Local feed for the Uttar Pradesh News category (23 Dec 2026). Same note: check the log line "Feed not loaded".
      'https://indianexpress.com/section/cities/lucknow/feed/',
      // Sports (27 Dec 2026; same note as The Hindu's sport feed: checked, articles read at 300-580 words).
      'https://indianexpress.com/section/sports/feed/',
    ],
  },
  {
    key: 'hindustan-times',
    name: 'Hindustan Times',
    hosts: ['hindustantimes.com'],
    feeds: [
      'https://www.hindustantimes.com/feeds/rss/latest/rssfeed.xml',
      // Local feeds for the Haryana News category (same note as the Indian Express one: check the log line "Feed not loaded").
      'https://www.hindustantimes.com/feeds/rss/cities/chandigarh-news/rssfeed.xml',
      'https://www.hindustantimes.com/feeds/rss/cities/gurugram-news/rssfeed.xml',
      // Local feeds for the Uttar Pradesh News category (23 Dec 2026; same note).
      'https://www.hindustantimes.com/feeds/rss/cities/lucknow-news/rssfeed.xml',
      'https://www.hindustantimes.com/feeds/rss/cities/noida-news/rssfeed.xml',
      // Local feeds for the Delhi, Maharashtra and Karnataka sections (24 Dec 2026; same note).
      'https://www.hindustantimes.com/feeds/rss/cities/delhi-news/rssfeed.xml',
      'https://www.hindustantimes.com/feeds/rss/cities/mumbai-news/rssfeed.xml',
      'https://www.hindustantimes.com/feeds/rss/cities/pune-news/rssfeed.xml',
      'https://www.hindustantimes.com/feeds/rss/cities/bengaluru-news/rssfeed.xml',
    ],
  },
  {
    key: 'ndtv',
    name: 'NDTV',
    hosts: ['ndtv.com'],
    feeds: ['https://feeds.feedburner.com/NDTV-LatestNews'],
  },
  {
    key: 'times-of-india',
    name: 'The Times of India',
    hosts: ['timesofindia.indiatimes.com', 'indiatimes.com'],
    feeds: ['https://timesofindia.indiatimes.com/rssfeedstopstories.cms'],
  },
  {
    key: 'business-standard',
    name: 'Business Standard',
    hosts: ['business-standard.com'],
    // Not polled: the feed https://www.business-standard.com/rss/latest.rss answers HTTP 403 to
    // Vercel's servers (seen in the production logs on 21 Nov 2026, every run).
    feeds: [],
  },
  {
    key: 'india-today',
    name: 'India Today',
    hosts: ['indiatoday.in'],
    feeds: ['https://www.indiatoday.in/rss/1206578'],
  },
  {
    key: 'news18',
    name: 'News18',
    hosts: ['news18.com'],
    // Not polled: https://www.news18.com/commonfeeds/v1/eng/rss/text.xml answers HTTP 403 to
    // Vercel's servers (21 Nov 2026). Put the feed back here if the publisher stops blocking us.
    feeds: [],
  },
  {
    key: 'scroll',
    name: 'Scroll.in',
    hosts: ['scroll.in'],
    feeds: ['https://feeds.feedburner.com/ScrollinArticles.rss'],
  },
  {
    key: 'bbc',
    name: 'BBC News',
    hosts: ['bbc.com', 'bbc.co.uk'],
    feeds: [
      'https://feeds.bbci.co.uk/news/world/rss.xml',
      'https://feeds.bbci.co.uk/news/business/rss.xml',
      'https://feeds.bbci.co.uk/news/world/asia/india/rss.xml',
    ],
  },
  {
    key: 'al-jazeera',
    name: 'Al Jazeera',
    hosts: ['aljazeera.com'],
    feeds: ['https://www.aljazeera.com/xml/rss/all.xml'],
  },
]

/** Google Trends "trending now" RSS for India. Optional signal; failures are ignored. */
export const TRENDS_FEED = 'https://trends.google.com/trending/rss?geo=IN'
/**
 * Google Trends countries read for story picks (owner, 22 Dec 2026: the site's readers are global). India first, then the largest
 * English-reading audiences; a story trending in several of them ranks higher (lib/news/viewership.ts).
 */
export const TREND_GEOS = ['IN', 'US', 'GB', 'CA', 'AU', 'AE'] as const
export const trendsFeedFor = (geo: string) => `https://trends.google.com/trending/rss?geo=${geo}`

function hostOf(raw: string | null | undefined): string | null {
  if (!raw) return null
  try {
    const u = new URL(String(raw).trim())
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return null
    return u.hostname.toLowerCase()
  } catch {
    return null
  }
}

/** The trusted publisher a URL belongs to, or null. Matches the host and its subdomains only. */
export function publisherForUrl(raw: string | null | undefined): Publisher | null {
  const host = hostOf(raw)
  if (!host) return null
  for (const p of PUBLISHERS) {
    if (p.hosts.some((h) => host === h || host.endsWith(`.${h}`))) return p
  }
  return null
}

export function isTrustedUrl(raw: string | null | undefined): boolean {
  return publisherForUrl(raw) !== null
}

/** Hosts whose pages count as primary/official documents when a source article links to them. */
const PRIMARY_HOST_PATTERNS: RegExp[] = [
  /(^|\.)gov\.in$/i,
  /(^|\.)nic\.in$/i,
  /(^|\.)gov$/i,
  /(^|\.)gov\.uk$/i,
  /(^|\.)europa\.eu$/i,
  /(^|\.)un\.org$/i,
  /(^|\.)who\.int$/i,
  /(^|\.)imf\.org$/i,
  /(^|\.)worldbank\.org$/i,
  /(^|\.)rbi\.org\.in$/i,
  /(^|\.)sci\.gov\.in$/i,
  /(^|\.)pib\.gov\.in$/i,
  // Added 24 Dec 2026 (articles built on primary documents): courts outside gov.in/nic.in, other governments,
  // international bodies and stock-exchange filings.
  /(^|\.)allahabadhighcourt\.in$/i,
  /(^|\.)gov\.[a-z]{2}$/i,
  /(^|\.)gc\.ca$/i,
  /(^|\.)int$/i,
  /(^|\.)bseindia\.com$/i,
  /(^|\.)nseindia\.com$/i,
  /(^|\.)sec\.gov$/i,
]

export function isPrimarySourceUrl(raw: string | null | undefined): boolean {
  const host = hostOf(raw)
  if (!host) return false
  return PRIMARY_HOST_PATTERNS.some((re) => re.test(host))
}
