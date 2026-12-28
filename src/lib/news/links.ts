/**
 * Deterministic link building for generated articles. Pure and unit-tested.
 *
 * The model never writes links (the sanitiser strips them). Links are added here from data we
 * trust: published NewsEdition articles for internal links, and the publishers (and official
 * documents) the story actually came from for external links. Nothing is invented.
 */
import { cleanSourceName, safeHttpUrl } from '../sources'
import { isDocumentLink } from './primary'
import { wrapSources } from './sourcesBlock'

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

export interface InternalCandidate {
  title: string
  slug: string
  tags: string[] | null
}

export interface ExternalSource {
  name: string
  url: string
  title?: string
}

/** Replaces the first whole-word, case-insensitive occurrence of `phrase` in text that is not already inside a tag. */
function linkFirstOccurrence(paragraphInner: string, phrase: string, anchor: (matched: string) => string): string | null {
  const re = new RegExp(`(^|[^\\w>])(${escapeRegExp(phrase)})(?=$|[^\\w<])`, 'i')
  // Work only on text outside existing tags/anchors.
  const parts = paragraphInner.split(/(<a\b[\s\S]*?<\/a>|<[^>]+>)/i)
  for (let i = 0; i < parts.length; i += 2) {
    const m = parts[i].match(re)
    if (!m || m.index === undefined) continue
    const start = m.index + m[1].length
    const matched = m[2]
    parts[i] = parts[i].slice(0, start) + anchor(matched) + parts[i].slice(start + matched.length)
    return parts.join('')
  }
  return null
}

/**
 * Names of institutions that appear in many unrelated stories ("Enforcement Directorate", "Allahabad High Court"): a
 * link on them sent readers to another case (night check, 24 Dec 2026), so they are never used as link text.
 */
const INSTITUTION_RE = /\b(?:court|bench|directorate|ministry|department|commission|police|government|board|authority|agency|bureau|tribunal|assembly|parliament|lok sabha|rajya sabha|party|congress|bjp|council|corporation|university|bank|army|navy)\b/i

/**
 * A place on its own ("Uttar Pradesh", "West Bengal", "Delhi", "India") is in hundreds of unrelated stories: the 25 Dec 2026 check
 * found "Uttar Pradesh" in a lekhpal-allowance article linked to an Akhilesh Yadav seat-talks story. Never link text.
 */
const PLACE_ONLY_RE = new RegExp(
  String.raw`^(?:the\s+)?(?:india|bharat|uttar pradesh|up|delhi|new delhi|delhi-ncr|ncr|haryana|punjab|bihar|maharashtra|gujarat|rajasthan|madhya pradesh|karnataka|kerala|tamil nadu|telangana|andhra pradesh|odisha|west bengal|bengal|assam|jharkhand|chhattisgarh|uttarakhand|himachal pradesh|goa|jammu and kashmir|jammu|kashmir|ladakh|manipur|meghalaya|mizoram|nagaland|tripura|sikkim|arunachal pradesh|lakshadweep|puducherry|chandigarh|andaman and nicobar|mumbai|kolkata|chennai|bengaluru|bangalore|hyderabad|pune|ahmedabad|jaipur|lucknow|patna|bhopal|noida|ghaziabad|gurugram|kanpur|varanasi|prayagraj|agra|ayodhya|pakistan|china|bangladesh|nepal|sri lanka|usa|us|united states|america|uk|united kingdom|britain|russia|ukraine|iran|israel|gaza|europe|asia|africa|middle east)$`,
  'i',
)

/** Link text that matches too many unrelated stories to be a link: a bare place, or an institution's name. */
export function isBroadLinkText(text: string): boolean {
  const t = text.replace(/\s+/g, ' ').trim()
  return PLACE_ONLY_RE.test(t) || INSTITUTION_RE.test(t)
}

/** Two or three capitalised words as written in the article: a person's (or similar) name, not a topic phrase. */
export function isPersonName(text: string): boolean {
  const t = text.trim()
  if (/^[A-Z][a-z]+(?:\s+[A-Z][a-z]+){1,2}$/.test(t)) return true
  // Initials too (28 Dec 2026: "DK Shivakumar" linked to a Karnataka cow-protection story): "DK Shivakumar", "Conrad K. Sangma",
  // "M. K. Stalin". It must end in a name word, so "UP Police" counts as well, which is no loss: an institution takes no link either.
  return /^(?:(?:[A-Z]{1,3}|[A-Z]\.|[A-Z][a-z]+)\s+){1,3}[A-Z][a-z]{2,}$/.test(t) && /[A-Z]{1,3}\.?\s/.test(t)
}

function phrasesFor(c: InternalCandidate): string[] {
  const tags = (c.tags ?? []).map((t) => t.trim()).filter((t) => t && !isBroadLinkText(t))
  const good = tags.filter((t) => t.includes(' ') ? t.length >= 6 : t.length >= 6)
  return good.sort((a, b) => b.length - a.length).slice(0, 4)
}

/**
 * Links the first natural mention of a related published article's topic. At most one link per
 * paragraph, one per candidate, never in the opening paragraph or inside a heading/anchor.
 */
export function insertInternalLinks(html: string, candidates: InternalCandidate[], max = 3): { html: string; linked: InternalCandidate[] } {
  const linked: InternalCandidate[] = []
  let first = true
  const out = html.replace(/<p>([\s\S]*?)<\/p>/g, (full, inner: string) => {
    if (first) { first = false; return full }
    if (linked.length >= max || /<a\b/i.test(inner) || /<strong>\s*Source:/i.test(inner)) return full
    for (const c of candidates) {
      if (linked.includes(c)) continue
      for (const phrase of phrasesFor(c)) {
        const replaced = linkFirstOccurrence(inner, phrase, (m) => `<a href="/article/${escapeHtml(c.slug)}">${m}</a>`)
        // A person's name in the text ("Suvendu Adhikari") is in every story about them: the 25 Dec 2026 night check found it
        // linked to older stories on another day's events. Topic phrases ("lakshadweep construction curbs") stay linkable.
        if (replaced && isPersonName(replaced.match(/<a href="\/article\/[^"]*">([^<]*)<\/a>/)?.[1] ?? '')) continue
        if (replaced) {
          linked.push(c)
          return `<p>${replaced}</p>`
        }
      }
    }
    return full
  })
  return { html: out, linked }
}

export function relatedArticlesBlock(candidates: InternalCandidate[], exclude: InternalCandidate[] = [], max = 3): string {
  const picks = candidates.filter((c) => !exclude.includes(c)).slice(0, max)
  if (picks.length === 0) return ''
  const items = picks.map((c) => `<li><a href="/article/${escapeHtml(c.slug)}">${escapeHtml(c.title)}</a></li>`).join('')
  // "More on this story" since 24 Dec 2026: the old heading marks the blocks matched loosely, which the article page drops.
  return `<h2>More on this story</h2><ul>${items}</ul>`
}

export interface FurtherReadingItem {
  label: string
  url: string
}

/** Official documents the source reports link to (government, regulators, courts, UN/WHO). Max three. */
export function primaryDocumentLinks(links: { url: string; text: string }[], max = 3): FurtherReadingItem[] {
  const out: FurtherReadingItem[] = []
  const seen = new Set<string>()
  for (const l of links) {
    const url = safeHttpUrl(l.url)
    if (!url || seen.has(url) || !isDocumentLink(url)) continue
    seen.add(url)
    let host = ''
    try { host = new URL(url).hostname.replace(/^www\./, '') } catch { continue }
    out.push({ label: l.text && l.text.length > 3 ? `${l.text} (${host})` : `Official document (${host})`, url })
    if (out.length >= max) break
  }
  return out
}

/** "Further reading": the other publishers that carried the story, plus official documents. */
export function furtherReadingBlock(otherSources: ExternalSource[], documents: FurtherReadingItem[]): string {
  const items: string[] = []
  for (const s of otherSources) {
    const url = safeHttpUrl(s.url)
    const name = cleanSourceName(s.name)
    if (!url || !name) continue
    const label = s.title ? `${name}: ${s.title}` : name
    items.push(`<li><a href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(label.slice(0, 160))}</a></li>`)
  }
  for (const d of documents) {
    const url = safeHttpUrl(d.url)
    if (!url) continue
    items.push(`<li><a href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(d.label.slice(0, 160))}</a></li>`)
  }
  if (items.length === 0) return ''
  return `<h2>Further reading</h2><ul>${items.join('')}</ul>`
}

export interface AssembleInput {
  bodyHtml: string
  internal: InternalCandidate[]
  primary: ExternalSource
  others: ExternalSource[]
  documents: FurtherReadingItem[]
  /** Credit paragraph for the cover image, already HTML. */
  imageCreditHtml?: string
}

export interface Assembled {
  html: string
  internalLinks: number
  externalLinks: number
}

/**
 * Final article HTML: body with inline internal links, then related reading, then one sources
 * block at the very end: official documents ("Further reading") and the cover note (only the AI-illustration label).
 * Owner decision 28 Nov 2026: the article never names its news sources, so there is no "Source:"
 * line and no link to another publisher (`primary` and `others` are accepted but not shown). Same day,
 * second decision: no image credit for photos either, so `imageCreditHtml` is empty unless the cover is
 * the labelled AI illustration (see `coverNoteHtml` in images.ts).
 */
export function assembleArticleHtml(input: AssembleInput): Assembled {
  const withInternal = insertInternalLinks(input.bodyHtml, input.internal, 3)
  const related = relatedArticlesBlock(input.internal, withInternal.linked, 3)
  const further = furtherReadingBlock([], input.documents)
  const credit = input.imageCreditHtml ?? ''
  // Further reading (official documents only) and the image credit go into one marked block at the
  // very end; the article page shows that block small, at the bottom of the page (see sourcesBlock.ts).
  const html = [withInternal.html.trimEnd(), related, wrapSources([further, credit])].filter(Boolean).join('\n')

  const count = (re: RegExp) => (html.match(re) || []).length
  return {
    html,
    internalLinks: count(/<a href="\/article\//g),
    externalLinks: count(/<a href="https?:\/\//g),
  }
}
