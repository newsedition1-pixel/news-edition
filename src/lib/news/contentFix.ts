/**
 * Content fixes for AI-written articles (owner request 24 Dec 2026, after AdSense rejected the site again for
 * "Low-value content"). Pure and unit-tested.
 *
 * What the review found on the site, and what each function here does about it:
 *   - Lines like "The reports do not mention ..." in almost every article: the text talks about its own sources
 *     instead of telling the news. `metaSourceHits` finds them (a new article is sent back to the writer) and
 *     `stripMetaSourceSentences` removes them from articles already published.
 *   - FAQs that repeat the body, bring in figures the body never gives, or contradict it: `filterFaqs`.
 *   - Literal "\n" sequences printed in the middle of the text: `fixLiteralEscapes`.
 *   - A generic three-point "Analysis" that could sit under any story: `specificAnalysisPoints` counts only the
 *     points that name something concrete from the story.
 *   - "Related reading" links to unrelated stories: `removeRelatedBlock` (old articles); new ones are matched
 *     more strictly in meta.ts.
 */
import { ANALYSIS_HEADING_RE, htmlToText, sentenceOverlap, sentencesOf } from './quality'

/** The model sometimes returns "\n" as two characters inside the HTML; browsers then print it. */
export function fixLiteralEscapes(html: string): string {
  return html
    .replace(/(?:\\r)?\\n/g, '\n')
    .replace(/\\t/g, ' ')
    .replace(/<p>\s*<\/p>/gi, '')
    .replace(/\n{3,}/g, '\n\n')
}

// Phrases where the article talks about its own material ("the reports", "the source") instead of the news.
// A named document ("the CAG report says", "the FIR does not name") is fine and is not matched: only plural
// "reports", "accounts", "coverage" and "sources".
const META_SOURCE_RES: RegExp[] = [
  /\b(?:the|these|those|both|available|news|media|initial|early|earlier|other|latest|published|several|some|many|most)\s+(?:reports|accounts|news reports|media reports)\b/i,
  /\b(?:according to|as per|based on|quoted in|cited in|mentioned in|in the|from the|per)\s+(?:the\s+)?(?:reports|media reports|news reports|accounts|source text|available information)\b/i,
  /\b(?:reports|accounts|coverage|sources|source text)\s+(?:do|does|did|have|has|had)\s*(?:not|n['’]t)\s+(?:yet\s+)?(?:mention|say|specify|state|give|disclose|detail|clarify|confirm|indicate|provide|include|name|identify|reveal|explain|offer|address|elaborate|describe|report)\b/i,
  /\b(?:reports|sources)\s+(?:suggest|suggested|indicate|indicated|say|said|state|stated|claim|claimed|note|noted|add|added)\b/i,
  /\bit\s+(?:is|was|remains)\s+(?:not|un)\s*(?:yet\s+)?(?:clear|known|specified|mentioned|disclosed)\s+(?:from|in)\s+(?:the\s+)?(?:reports?|accounts?|available)/i,
  /\b(?:no|further|more|exact|specific|additional)\s+details?\s+(?:on|about|of|regarding)?[^.]{0,60}?\s+(?:were|was|is|are|have been|has been)\s+(?:not\s+)?(?:mentioned|specified|disclosed|given|provided|available)\s+in\s+the\s+(?:reports?|accounts?)/i,
  /\b(?:were|was|is|are)\s+not\s+(?:mentioned|specified|stated|detailed)\b/i,
]

// An official answering the media is news, not talk about our sources: "the court described media reports ... as
// misleading", "the ministry denied reports that ..." (seen 24 Dec 2026: a Supreme Court statement was sent back for it).
const OFFICIAL_ANSWER_RE = /\b(?:denied|denies|dismissed|dismisses|rejected|rejects|refuted|refutes|described|describes|termed|terms|called|calls|branded|brands|clarified|clarifies|contradicted|contradicts)\b[^.]{0,40}\b(?:media |news |social media )?reports\b|\breports\b[^.]{0,80}\b(?:as )?(?:misleading|baseless|false|fake|incorrect|untrue|wrong)\b/i

function isMetaSentence(t: string): boolean {
  return META_SOURCE_RES.some((re) => re.test(t)) && !OFFICIAL_ANSWER_RE.test(t)
}

/** Sentences in the text that talk about "the reports" or say a detail was "not mentioned". */
export function metaSourceHits(text: string): string[] {
  const out: string[] = []
  for (const s of text.split(/(?<=[.!?])\s+|\n+/)) {
    const t = s.trim()
    if (t && isMetaSentence(t)) out.push(t.length > 140 ? `${t.slice(0, 140)}…` : t)
  }
  return out
}

function stripInner(inner: string): string {
  // Work on the text between tags only when the paragraph has no inline markup that a sentence split could break.
  if (/<(?!\/?(?:strong|em)\b)[^>]+>/i.test(inner)) return inner
  const sentences = inner.split(/(?<=[.!?][”"’]?)\s+/)
  const kept = sentences.filter((s) => !isMetaSentence(s.replace(/<[^>]+>/g, '')))
  return kept.join(' ').trim()
}

/** Removes the "the reports do not say" sentences from paragraphs and list items; empty blocks go too. */
export function stripMetaSourceSentences(html: string): { html: string; removed: number } {
  let removed = 0
  const out = html.replace(/<(p|li)>([\s\S]*?)<\/\1>/gi, (full, tag: string, inner: string) => {
    const plain = inner.replace(/<[^>]+>/g, '')
    if (!plain.split(/(?<=[.!?][”"’]?)\s+/).some(isMetaSentence)) return full
    const next = stripInner(inner)
    if (next === inner) return full
    removed += 1
    return next ? `<${tag}>${next}</${tag}>` : ''
  })
  return { html: out.replace(/<ul>\s*<\/ul>/gi, ''), removed }
}

const NUMBER_RE = /\d[\d,]*(?:\.\d+)?/g

function numbersIn(text: string): string[] {
  return (text.match(NUMBER_RE) || []).map((n) => n.replace(/,/g, '')).filter((n) => n.length > 0)
}

export interface FaqItem {
  question: string
  answer: string
}

/**
 * Keeps only the FAQs that help a reader: no answer that only restates a sentence of the body, no figure the
 * body never gives (that is how answers came to contradict the article), no "the reports do not say" answer,
 * no duplicate question. Fewer than two good ones means no FAQ block at all.
 */
export function filterFaqs(faqs: FaqItem[], bodyText: string, max = 3): { faqs: FaqItem[]; dropped: string[] } {
  const sentences = sentencesOf(bodyText)
  const bodyNumbers = new Set(numbersIn(bodyText))
  const seen = new Set<string>()
  const kept: FaqItem[] = []
  const dropped: string[] = []
  for (const f of faqs) {
    const q = f.question.trim()
    const a = f.answer.trim()
    const key = q.toLowerCase().replace(/[^a-z0-9 ]+/g, '').trim()
    let why = ''
    if (!q || !a) why = 'empty'
    else if (seen.has(key)) why = 'duplicate question'
    else if (metaSourceHits(a).length > 0 || /\b(?:do|does|did)\s*(?:not|n['’]t)\s+say\b/i.test(a)) why = 'answer talks about the sources'
    else if (numbersIn(a).some((n) => !bodyNumbers.has(n))) why = 'figure that is not in the article'
    else if (sentencesOf(a).some((s) => sentences.some((b) => sentenceOverlap(s, b) >= 0.6))) why = 'repeats the article'
    if (why) {
      dropped.push(`${q.slice(0, 80)} (${why})`)
      continue
    }
    seen.add(key)
    kept.push({ question: q, answer: a })
  }
  const final = kept.slice(0, max)
  if (final.length < 2) return { faqs: [], dropped: [...dropped, ...final.map((f) => `${f.question.slice(0, 80)} (too few good FAQs left)`)] }
  return { faqs: final, dropped }
}

const COMMON_CAPITALS = new Set(['The', 'This', 'That', 'These', 'Those', 'It', 'If', 'In', 'On', 'For', 'With', 'A', 'An', 'As', 'At', 'By', 'But', 'And', 'Or', 'Its', 'Their', 'When', 'While', 'Where', 'What', 'Why', 'How', 'Who', 'Such', 'Both', 'Any', 'Some', 'One', 'There', 'Here', 'I', 'We', 'They', 'He', 'She', 'Analysis'])

/** True when a point names something concrete: a figure, a date, or a proper name (not just a capital at the start). */
export function isSpecificPoint(text: string): boolean {
  const t = text.replace(/\s+/g, ' ').trim()
  if (/\d/.test(t)) return true
  const words = t.split(' ')
  // The first word is capitalised anyway; it counts only as a possessive ("Delhi's") or in a two-word name ("Supreme Court").
  if (/^[A-Z][a-z]+['’]s$/.test(words[0] ?? '') || (/^[A-Z][a-z]+$/.test(words[0] ?? '') && /^[A-Z][a-z]+/.test(words[1] ?? '') && !COMMON_CAPITALS.has(words[0]))) return true
  return words.slice(1).some((w) => {
    const clean = w.replace(/^[“"'(‘]+|[”"'),.;:!?’]+$/g, '')
    return /^[A-Z][a-zA-Z.&'-]{1,}$/.test(clean) && !COMMON_CAPITALS.has(clean)
  })
}

/** The "what it means" section: how many points it has and how many of them name something concrete. Null when absent. */
export function analysisSection(contentHtml: string): { points: number; specific: number; heading: string } | null {
  const parts = contentHtml.split(/(<h2\b[^>]*>[\s\S]*?<\/h2>)/i)
  for (let i = 1; i < parts.length; i += 2) {
    const heading = htmlToText(parts[i])
    if (!ANALYSIS_HEADING_RE.test(heading)) continue
    const section = parts[i + 1] ?? ''
    const items = [...section.matchAll(/<li\b[^>]*>([\s\S]*?)<\/li>/gi)].map((m) => htmlToText(m[1]))
    const paras = [...section.replace(/<li\b[\s\S]*?<\/li>/gi, '').matchAll(/<p\b[^>]*>([\s\S]*?)<\/p>/gi)].map((m) => htmlToText(m[1]))
    const points = [...items, ...paras].filter((p) => p.trim().length > 0)
    return { points: points.length, specific: points.filter(isSpecificPoint).length, heading }
  }
  return null
}

/** The "Related reading on NewsEdition" block that older articles carry inside their text. */
export function removeRelatedBlock(html: string): string {
  return html.replace(/<h2>\s*Related reading on NewsEdition\s*<\/h2>\s*<ul>[\s\S]*?<\/ul>/gi, '')
}

export interface StoredArticle {
  content: string
  faqs: FaqItem[] | null
}

export interface CleanedArticle {
  content: string
  faqs: FaqItem[] | null
  changes: string[]
}

/**
 * The fixes that are safe on any article already published, without a new model call: literal "\n", the
 * "reports do not say" sentences, the unrelated related-reading block and the FAQs that fail `filterFaqs`.
 * Facts, quotes and headings are left as they are.
 */
export function cleanStoredArticle(a: StoredArticle, opts: { dropRelated?: boolean } = {}): CleanedArticle {
  const changes: string[] = []
  let content = a.content
  const unescaped = fixLiteralEscapes(content)
  if (unescaped !== content) changes.push('removed literal \\n characters')
  content = unescaped
  const stripped = stripMetaSourceSentences(content)
  if (stripped.removed > 0) changes.push(`removed ${stripped.removed} "the reports do not say" line(s)`)
  content = stripped.html
  if (opts.dropRelated) {
    const noRelated = removeRelatedBlock(content)
    if (noRelated !== content) changes.push('removed the old related-reading block')
    content = noRelated
  }
  let faqs = a.faqs
  if (faqs && faqs.length > 0) {
    const r = filterFaqs(faqs, htmlToText(content), 4)
    if (r.dropped.length > 0) changes.push(`dropped ${r.dropped.length} FAQ(s)`)
    faqs = r.faqs.length > 0 ? r.faqs : null
  }
  return { content, faqs, changes }
}

export interface HealthInput {
  title: string
  content: string
  faqs: FaqItem[] | null
}

export interface ArticleHealth {
  /** 0 (empty) to 5 (nothing the checks can find). */
  score: number
  weak: boolean
  reasons: string[]
}

const HOROSCOPE_RE = /\b(horoscope|rashifal|zodiac|tarot|astrolog)/i

/**
 * What an editor would flag on a published article, with the fixes from `cleanStoredArticle` already applied.
 * Used for the list of weak articles the owner decides on (rewrite, hide from search, or take down).
 */
export function articleHealth(a: HealthInput): ArticleHealth {
  const cleaned = cleanStoredArticle({ content: a.content, faqs: a.faqs }, { dropRelated: true })
  const text = htmlToText(cleaned.content)
  const words = text.split(/\s+/).filter(Boolean).length
  const reasons: string[] = []
  let score = 5
  if (HOROSCOPE_RE.test(a.title)) {
    reasons.push('horoscope or astrology')
    score -= 3
  }
  if (words < 400) {
    reasons.push(`short (${words} words)`)
    score -= 2
  } else if (words < 550) {
    reasons.push(`thin (${words} words)`)
    score -= 1
  }
  const metaBefore = metaSourceHits(htmlToText(a.content)).length
  if (metaBefore >= 3) {
    reasons.push(`${metaBefore} "the reports say / do not say" lines`)
    score -= 1
  }
  const analysis = analysisSection(cleaned.content)
  if (analysis && analysis.points > 0 && analysis.specific < 2) {
    reasons.push('generic analysis')
    score -= 1
  }
  const quotes = (text.match(/[“"][^“”"]{12,400}[”"]/g) || []).length
  const official = /\b(order|statement|notification|circular|press release|judgment|ruling|FIR|affidavit|data released|bulletin)\b/i.test(text)
  if (quotes === 0 && !official) {
    reasons.push('no official statement, order or document in the text')
    score -= 1
  }
  if (a.faqs && a.faqs.length > 0 && (cleaned.faqs?.length ?? 0) < a.faqs.length) {
    reasons.push(`${a.faqs.length - (cleaned.faqs?.length ?? 0)} weak FAQ(s)`)
  }
  score = Math.max(0, Math.min(5, score))
  return { score, weak: score <= 3, reasons }
}

/**
 * Checks on a new draft that send it back to the writer (they become blocking issues in the pipeline): talk about
 * "the reports", and a "what it means" section whose points name nothing concrete.
 */
export function draftIssues(contentHtml: string, faqs: FaqItem[]): string[] {
  const issues: string[] = []
  const body = htmlToText(contentHtml)
  const meta = metaSourceHits(`${body}\n${faqs.map((f) => f.answer).join('\n')}`)
  if (meta.length > 0) {
    issues.push(`The article talks about its own sources instead of the news, for example: "${meta[0]}". Never mention "the reports", "accounts" or "sources", and never write that a detail was not mentioned or not specified: if a detail is not in the material, leave it out.`)
  }
  const analysis = analysisSection(contentHtml)
  if (analysis && analysis.points >= 2 && analysis.specific < 2) {
    issues.push(`The "${analysis.heading.slice(0, 60)}" section is generic: its points could sit under any story. Each point must name a concrete person, body, place, figure or date from the material and say what it means for them.`)
  }
  return issues
}

const MIN_GATE_WORDS = 400
const MAX_GATE_FAQS = 3

export interface GateInput {
  /** Final article HTML, as it will be saved (body, related block, sources block). */
  html: string
  faqs: FaqItem[]
  /** What the article was built on (primary.ts); null means none was found. */
  primaryKind: string | null
  /** Outlet names that must never appear as a source in the text (owner rule, 28 Nov 2026). */
  outletHits: string[]
  /** True when the cover is a real photo (publisher or Wikimedia), which must carry no credit line. */
  photoCover: boolean
}

/**
 * The last check before an automatic article goes live (owner request 24 Dec 2026: "automatic fix kr dena"). The
 * writer has already had its one rewrite for these faults; whatever is still wrong here keeps the article as a draft
 * for an editor (it is never deleted), with the reasons in the admin log.
 */
export function publishGate(g: GateInput): string[] {
  const issues: string[] = []
  const body = htmlToText(g.html.replace(/<div class="article-sources">[\s\S]*$/i, ''))
  const words = body.split(/\s+/).filter(Boolean).length
  if (!g.primaryKind) issues.push('no official document or on-record statement behind it')
  if (words < MIN_GATE_WORDS) issues.push(`only ${words} words`)
  const meta = metaSourceHits(`${body}\n${g.faqs.map((f) => f.answer).join('\n')}`)
  if (meta.length > 0) issues.push(`talks about "the reports" (${meta.length} line(s))`)
  const analysis = analysisSection(g.html)
  if (!analysis || analysis.points === 0) issues.push('no "what it means" section')
  else if (analysis.specific < 2) issues.push('generic "what it means" section')
  if (g.faqs.length > MAX_GATE_FAQS) issues.push(`${g.faqs.length} FAQs (max ${MAX_GATE_FAQS})`)
  const kept = filterFaqs(g.faqs, body, MAX_GATE_FAQS).faqs.length
  if (g.faqs.length > 0 && kept < g.faqs.length) issues.push('FAQs repeat or go beyond the article')
  if (g.outletHits.length > 0) issues.push(`names a news outlet as a source (${g.outletHits[0].slice(0, 60)})`)
  if (/Related reading on NewsEdition/i.test(g.html)) issues.push('old related-reading block')
  if (g.photoCover && /\b(?:cover image|image|photo|picture)\s*(?:\(file photo\))?\s*(?:credit)?\s*:/i.test(htmlToText(g.html.match(/<div class="article-sources">[\s\S]*$/i)?.[0] ?? ''))) {
    issues.push('image credit line on a cover photo')
  }
  return issues
}

/**
 * Owner 24 Dec 2026 ("AI line bhi hatao"): the website no longer shows "Cover image: AI-generated illustration". The
 * line stays in the stored HTML, because the social posts read it (Instagram keeps its own AI line, compose.ts
 * hasAiCover) and the hero picker uses it to prefer real photos; the article page removes it before showing.
 */
export function hideAiCoverLabel(html: string): string {
  return html.replace(/<p>\s*(?:<em>)?\s*Cover image:\s*AI-generated illustration[\s\S]*?<\/p>/gi, '')
}

/** A cover caption without file-name leftovers: "File:", a numbered copy "(2)" or an extension (seen 24 Dec 2026). */
export function cleanCaption(alt: string | null | undefined): string {
  return String(alt ?? '')
    .replace(/^\s*File:\s*/i, '')
    .replace(/\.(?:jpe?g|png|webp|gif|tiff?)\s*$/i, '')
    .replace(/\s*\(\d{1,3}\)\s*$/, '')
    .replace(/\s+/g, ' ')
    .trim()
}
