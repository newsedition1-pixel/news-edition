// Builds /llms.txt: the plain-text guide for AI answer engines (ChatGPT, Claude, Perplexity, Gemini).
// It is generated from the database, so a new category or a new story shows up without a code change
// (the old static public/llms.txt had no Sports or Technology and was never updated). Pure function:
// pass rows in, get the text back.

import { siteUrl, SECTION_TOPICS } from './seo'

export interface LlmsCategory {
  name: string
  slug: string
  description?: string | null
}

export interface LlmsArticle {
  slug: string
  title: string
  publishedAt: Date | null
  categoryName?: string | null
}

// Used when the database cannot be read. Same sections the site has.
export const FALLBACK_CATEGORIES: LlmsCategory[] = [
  { name: 'India', slug: 'india' },
  { name: 'World', slug: 'world' },
  { name: 'Politics', slug: 'politics' },
  { name: 'Business', slug: 'business' },
  { name: 'Entertainment', slug: 'entertainment' },
  { name: 'Sports', slug: 'sports' },
  { name: 'Technology', slug: 'technology' },
  { name: 'Governance', slug: 'governance' },
  { name: 'State', slug: 'state' },
  { name: 'Haryana', slug: 'haryana-news' },
  { name: 'Uttar Pradesh', slug: 'uttar-pradesh-news' },
  { name: 'Delhi', slug: 'delhi-news' },
  { name: 'Maharashtra', slug: 'maharashtra-news' },
  { name: 'Karnataka', slug: 'karnataka-news' },
  { name: 'Tamil Nadu', slug: 'tamil-nadu-news' },
  { name: 'Kerala', slug: 'kerala-news' },
]

// Response headers of /llms.txt. The route is rendered per request and the CDN keeps a copy for 10 minutes, so the first
// request after a quiet stretch is never an hours-old build-time copy (15 Dec 2026: the newest 3 stories were missing,
// because `revalidate` only refreshes after a visit and serves the old copy to that visitor). The page built from a
// failed database read (sections only) must never be cached, otherwise it would stand in for the real list.
export const LLMS_CACHE_SECONDS = 600
export function llmsHeaders(fromDatabase: boolean): Record<string, string> {
  return {
    'Content-Type': 'text/plain; charset=utf-8',
    'Cache-Control': fromDatabase ? `public, s-maxage=${LLMS_CACHE_SECONDS}` : 'no-store',
  }
}

/** Markdown link text cannot hold square brackets or line breaks. */
function linkText(s: string): string {
  return s.replace(/[\[\]]/g, '').replace(/\s+/g, ' ').trim()
}

function oneLine(s: string | null | undefined, max = 140): string {
  const t = String(s ?? '').replace(/\s+/g, ' ').trim()
  return t.length <= max ? t : t.slice(0, max - 1).replace(/[,:;\- ]+$/, '') + '…'
}

function day(d: Date | null): string {
  return d ? d.toISOString().slice(0, 10) : ''
}

export function buildLlmsTxt(categories: LlmsCategory[], recent: LlmsArticle[]): string {
  const cats = categories.length > 0 ? categories : FALLBACK_CATEGORIES
  const names = cats.map((c) => c.name).join(', ')

  const sections = cats.map((c) => {
    // One honest line per known section (SECTION_TOPICS in seo.ts, shared with the category meta descriptions).
    // Unknown sections use their own description from the admin panel, or a plain default.
    const line = SECTION_TOPICS[c.slug] || oneLine(c.description) || `latest ${c.name} news`
    return `- [${linkText(c.name)}](${siteUrl}/${c.slug}): ${line}`
  })

  const latest = recent
    .filter((a) => a.title && a.slug)
    .map((a) => {
      const meta = [a.categoryName, day(a.publishedAt)].filter(Boolean).join(', ')
      return `- [${linkText(a.title)}](${siteUrl}/article/${a.slug})${meta ? `: ${meta}` : ''}`
    })

  return [
    '# NewsEdition',
    '',
    `> NewsEdition is an independent Indian digital news platform founded in 2024 by Amit Gautam (Founder and Editor-in-Chief). It publishes news in English: ${names}.`,
    '',
    // Since 28 Nov 2026 articles name no news outlet and have no Source: line (owner decision); only official
    // documents are linked. Keep this line in step with the "How we use AI tools" part of /editorial-policy.
    'NewsEdition articles carry a named author, a publication time and a last-updated time. Author pages list each author\'s published work. Where a story rests on an official document (a court order, a government notice, a company filing), the article links to it at the end.',
    '',
    '## Sections',
    '',
    ...sections,
    '',
    ...(latest.length > 0 ? ['## Latest stories', '', ...latest, ''] : []),
    '## About the publisher',
    '',
    `- [About NewsEdition](${siteUrl}/about): who runs the site and why it exists`,
    `- [Editorial Policy](${siteUrl}/editorial-policy): who runs the site, how AI tools are used`,
    `- [Corrections Policy](${siteUrl}/corrections): how to report an error`,
    `- [Grievance Officer](${siteUrl}/grievance): who handles complaints about content, and how to reach them`,
    `- [Contact](${siteUrl}/contact): how to reach the newsroom`,
    `- [Privacy Policy](${siteUrl}/privacy)`,
    `- [Terms of Service](${siteUrl}/terms)`,
    '',
    '## For crawlers and feeds',
    '',
    `- [RSS feed](${siteUrl}/feed.xml): the 50 newest articles`,
    `- [XML sitemap](${siteUrl}/sitemap.xml): all published pages`,
    `- [Google News sitemap](${siteUrl}/news-sitemap.xml): stories from the last two days`,
    '',
    '## Optional',
    '',
    '- [Telegram channel](https://t.me/newsedition)',
    '- [YouTube](https://www.youtube.com/@NewsEdition1)',
    '- [Instagram](https://www.instagram.com/newseditionofficial)',
    '- [X](https://x.com/NewsEdition_1)',
    '- [Facebook](https://www.facebook.com/profile.php?id=61574145775907)',
    '- [LinkedIn](https://www.linkedin.com/company/newsedition-in/)',
    '',
  ].join('\n')
}
