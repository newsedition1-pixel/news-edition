/**
 * Primary material for an article (owner request 24 Dec 2026: "articles sarkari bayan, court order jaise asli dastavez
 * ya apni reporting par likhe jaayein"). Pure and unit-tested; the fetching is in pipeline.ts.
 *
 * An article is now built on one of two things, and a story with neither is skipped (no model call is spent):
 *   - `document`: an official document the reports link to (a ministry or regulator release, a court order, a
 *     government notice, a stock-exchange filing), fetched and given to the writer as the main material;
 *   - `statement`: on-record statements in the reports by named officials, courts, police, regulators or companies
 *     (who said or ordered what, in what capacity), which the article is built around and attributes to them.
 * The publishers' reports are then only used to check facts and for context, and are never named (owner rule).
 */
import { isPrimarySourceUrl } from './publishers'

export type PrimaryKind = 'document' | 'statement'

export interface PrimaryDocument {
  url: string
  host: string
  title: string
  text: string
  wordCount: number
}

/** Pages that are a site's front door or a share button, not a document. */
const NOT_A_DOCUMENT_PATH = /^\/?(?:$|index(?:\.\w+)?$|home(?:\.\w+)?$|en\/?$|hi\/?$|default\.aspx$|sitemap|contact|about|login|search|rss|feed)/i

/** A link that points at an official document (not a home page, a login, a share link or a picture). */
export function isDocumentLink(raw: string): boolean {
  if (!isPrimarySourceUrl(raw)) return false
  try {
    const u = new URL(raw)
    const path = u.pathname.replace(/\/+$/, '')
    if (NOT_A_DOCUMENT_PATH.test(path.replace(/^\//, ''))) return false
    if (/\.(?:jpe?g|png|gif|webp|svg|mp4|mp3|zip|css|js)$/i.test(path)) return false
    // A bare section page ("/ministries", "/media") is too short to be one document, unless it has a query (PIB's PRID=...).
    return path.split('/').filter(Boolean).join('/').length >= 8 || u.search.length > 3
  } catch {
    return false
  }
}

export function isPdfLink(raw: string): boolean {
  try {
    return /\.pdf$/i.test(new URL(raw).pathname)
  } catch {
    return false
  }
}

/** Distinct document links from the reports, web pages first (they can be read), at most `max`. */
export function documentCandidates(links: { url: string; text: string }[], max = 4): { url: string; text: string; pdf: boolean }[] {
  const seen = new Set<string>()
  const out: { url: string; text: string; pdf: boolean }[] = []
  for (const l of links) {
    const url = l.url.split('#')[0]
    if (seen.has(url) || !isDocumentLink(url)) continue
    seen.add(url)
    out.push({ url, text: l.text, pdf: isPdfLink(url) })
  }
  return out.sort((a, b) => Number(a.pdf) - Number(b.pdf)).slice(0, max)
}

const ACTOR_RE = /\b(?:minister|ministry|chief minister|governor|president|prime minister|pmo|court|bench|judge|justice|tribunal|police|superintendent|ssp|dgp|inspector|magistrate|collector|commissioner|spokesperson|spokesman|spokeswoman|officials?|officer|department|authority|government|administration|secretary|director|chairman|chairperson|ceo|managing director|company|board|regulator|commission|rbi|sebi|cbi|nia|army|navy|air force|mea|embassy|mayor|mla|mp|ministers?|cabinet|council|corporation|university|hospital|union|party|leader)\b/i
const VERB_RE = /\b(?:said|says|told|stated|announced|ordered|directed|observed|ruled|held|issued|declared|confirmed|clarified|added|noted|warned|asked|according to|in a statement|in its order|in a notification|in a press release|wrote|posted|approved|sanctioned|notified|filed|registered|arrested|charged)\b/i
const QUOTE_RE = /[“"][^“”"]{15,}[”"]/
const DOCUMENT_WORD_RE = /\b(?:order|statement|notification|circular|press release|judgment|judgement|verdict|ruling|affidavit|chargesheet|charge sheet|FIR|filing|bulletin|gazette|resolution|guidelines|notice|report tabled|data released|budget)\b/i

/** Sentences of the reports in which a named official body or person says, orders or records something. */
export function officialStatements(texts: string[]): { strong: string[]; all: string[] } {
  const strong: string[] = []
  const all: string[] = []
  for (const text of texts) {
    for (const raw of text.split(/(?<=[.!?][”"]?)\s+|\n+/)) {
      const s = raw.trim()
      if (s.split(/\s+/).length < 6 || !VERB_RE.test(s)) continue
      // A named person's own words in quotation marks are on the record even without a title in the same sentence
      // ("Fadnavis said ..."); otherwise the sentence needs an official body or role (24 Dec 2026, first runs).
      const quoted = QUOTE_RE.test(s)
      if (!quoted && !ACTOR_RE.test(s)) continue
      all.push(s)
      if (quoted || DOCUMENT_WORD_RE.test(s)) strong.push(s)
    }
  }
  return { strong, all }
}

/** What the article can be built on, or null when the story has no primary material (then it is skipped). */
export function primaryAnchor(input: { documents: PrimaryDocument[]; reportTexts: string[] }): { kind: PrimaryKind; statements: number } | null {
  const st = officialStatements(input.reportTexts)
  if (input.documents.length > 0) return { kind: 'document', statements: st.all.length }
  // Two or more on-record sentences, at least one with the exact words or a named order/statement/notice.
  if (st.strong.length >= 1 && st.all.length >= 2) return { kind: 'statement', statements: st.all.length }
  return null
}
