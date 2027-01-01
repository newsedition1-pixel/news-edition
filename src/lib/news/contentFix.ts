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
import { isBroadLinkText, isPersonName } from './links'
import { ANALYSIS_HEADING_RE, contentWords, htmlToText, sentenceOverlap, sentencesOf } from './quality'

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
  // 30 Dec 2026 watch: "No reaction from the state government ... was included in the available material."
  /\b(?:in|from)\s+the\s+(?:available|provided|supplied|source)\s+(?:material|materials|text|information|documents?)\b/i,
  // 28 Dec 2026 watch: "Reports from Assam indicate ... the total casualties could be as high as 18".
  /\b(?:reports|unconfirmed reports)\s+from\s+[a-z][\w-]+(?:\s+[a-z][\w-]+)?\s+(?:indicate|indicated|suggest|suggested|say|said|show|showed|claim|claimed|state|stated)\b/i,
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

/** A rough word stem, so "listed", "lists" and "list" or "policies" and "policy" count as the same word. */
function stem(word: string): string {
  const w = word.toLowerCase()
  const cut = w.replace(/(?:ies|ied)$/, 'y').replace(/(?:ing|ed|es|s|ly|ment|ments|tion|tions)$/, '')
  return (cut.length >= 4 ? cut : w).slice(0, 6)
}

// Plain words an answer may use without the body having them ("must", "because", "announced"): only the other words count as new.
const GENERIC_WORDS = new Set([
  'because', 'must', 'need', 'needs', 'needed', 'apply', 'applies', 'request', 'requests', 'use', 'used', 'using', 'set', 'aside', 'now', 'yes',
  'announced', 'announce', 'reply', 'replied', 'figure', 'figures', 'loss', 'risen', 'rise', 'rises', 'expensive', 'costlier', 'cheaper', 'listed',
  'lists', 'list', 'mention', 'mentions', 'include', 'includes', 'including', 'given', 'gives', 'give', 'get', 'gets', 'got', 'make', 'makes', 'made',
  'take', 'takes', 'took', 'still', 'only', 'just', 'earlier', 'later', 'first', 'last', 'each', 'every', 'other', 'many', 'much', 'several', 'there',
  'here', 'then', 'them', 'these', 'those', 'being', 'does', 'did', 'done', 'can', 'cannot', 'should', 'may', 'might', 'shall', 'number', 'total',
  'people', 'person', 'case', 'cases', 'decision', 'decided', 'decide', 'answer', 'question', 'happen', 'happened', 'next', 'step', 'steps',
])

/** Content words of an answer that the body never uses (by rough stem), leaving out plain words any answer may use. */
export function novelWords(answer: string, bodyText: string): string[] {
  const body = new Set([...contentWords(bodyText)].map(stem))
  return [...contentWords(answer)].filter((w) => !GENERIC_WORDS.has(w) && !/^\d/.test(w) && !body.has(stem(w)))
}

/** Answers this close to a sentence of the body only repeat it (Jaccard share of content words; 0.6 until 25 Dec 2026). */
export const FAQ_REPEAT_OVERLAP = 0.55
/** An answer with this many words the body never uses brings in something the article does not say (25 Dec 2026). */
export const FAQ_NOVEL_WORDS = 4
export const FAQ_NOVEL_SHARE = 0.4

export interface FaqItem {
  question: string
  answer: string
}

/**
 * Keeps only the FAQs that help a reader: no answer that only restates a sentence of the body, no figure the
 * body never gives (that is how answers came to contradict the article), no answer built on words the body never
 * uses (a claim the article does not make), no "the reports do not say" answer, no duplicate question. Fewer than two good ones means no FAQ block at all.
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
    else if (sentencesOf(a).some((s) => sentences.some((b) => sentenceOverlap(s, b) >= FAQ_REPEAT_OVERLAP))) why = 'repeats the article'
    else {
      // 25 Dec 2026 check: "his government prioritised fairness, transparency, and proper reservation policies" answered a FAQ
      // on an article that never mentions reservation. Words the body never uses mean the answer goes beyond the article.
      const novel = novelWords(a, bodyText)
      const all = contentWords(a).size
      if (novel.length >= FAQ_NOVEL_WORDS && novel.length >= all * FAQ_NOVEL_SHARE) why = `goes beyond the article (${novel.slice(0, 4).join(', ')})`
    }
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

// Hedged guesses ("this could mean", "suggests", "implies", "may shape"): the 25 Dec 2026 check found "what it means" sections
// made only of these. Lower-case "may" only, so the month does not count.
const SPECULATION_RE = /\b(?:could|might|would likely|likely to|is likely|are likely|suggests?|suggesting|impl(?:y|ies|ying)|indicates? that|signals?|perhaps|possibly|potentially|appears? to|seems? to|remains? to be seen)\b|\bmay\b/

/** True when a point is a guess ("this could mean ...", "... suggests ...") rather than a plain consequence of the facts. */
export function isSpeculativePoint(text: string): boolean {
  return SPECULATION_RE.test(text.replace(/\bMay\b/g, ''))
}

/** The "what it means" section: how many points it has, how many name something concrete and how many are guesses. Null when absent. */
export function analysisSection(contentHtml: string): { points: number; specific: number; speculative: number; heading: string } | null {
  const parts = contentHtml.split(/(<h2\b[^>]*>[\s\S]*?<\/h2>)/i)
  for (let i = 1; i < parts.length; i += 2) {
    const heading = htmlToText(parts[i])
    if (!ANALYSIS_HEADING_RE.test(heading)) continue
    const section = parts[i + 1] ?? ''
    const items = [...section.matchAll(/<li\b[^>]*>([\s\S]*?)<\/li>/gi)].map((m) => htmlToText(m[1]))
    const paras = [...section.replace(/<li\b[\s\S]*?<\/li>/gi, '').matchAll(/<p\b[^>]*>([\s\S]*?)<\/p>/gi)].map((m) => htmlToText(m[1]))
    const points = [...items, ...paras].filter((p) => p.trim().length > 0)
    return { points: points.length, specific: points.filter(isSpecificPoint).length, speculative: points.filter(isSpeculativePoint).length, heading }
  }
  return null
}

/** The "what it means" section's heading and text, and the body without it. Null when there is no such section. */
export function splitAnalysis(contentHtml: string): { heading: string; text: string; rest: string } | null {
  const parts = contentHtml.split(/(<h2\b[^>]*>[\s\S]*?<\/h2>)/i)
  for (let i = 1; i < parts.length; i += 2) {
    const heading = htmlToText(parts[i])
    if (!ANALYSIS_HEADING_RE.test(heading)) continue
    const rest = [...parts.slice(0, i), ...parts.slice(i + 2)].join('')
    return { heading, text: htmlToText(parts[i + 1] ?? ''), rest: htmlToText(rest) }
  }
  return null
}

/**
 * Letters from another script in an English article (25 Dec 2026 night check: the Arabic word "قانون" in a "What it means"
 * heading). Latin letters with accents (Niño, José) are fine; Arabic, Devanagari, Bengali, Cyrillic, Chinese and the like are not.
 */
export function foreignScriptWords(text: string): string[] {
  const out = new Set<string>()
  for (const m of text.matchAll(/[\p{L}\p{M}]+/gu)) {
    if (/\p{L}/u.test(m[0].replace(/[\p{Script=Latin}\p{M}]/gu, ''))) out.add(m[0])
  }
  return [...out]
}

const NAME_STOP = new Set([...COMMON_CAPITALS, 'What', 'Why', 'How', 'January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday', 'India', 'Indian', 'Prime', 'Minister', 'Chief', 'Court', 'High', 'Supreme', 'Union', 'State', 'Government', 'Mr', 'Ms', 'Mrs', 'Dr'])

/** Two- or three-word names ("Ravi Kapoor", "Kumar Rajagopalan") in a text. */
function personLikeNames(text: string): string[] {
  const out = new Set<string>()
  for (const m of text.matchAll(/\b([A-Z][a-z]{2,})\s+([A-Z][a-z]{2,})(?:\s+([A-Z][a-z]{2,}))?(?:['’]s)?\b/g)) {
    const words = [m[1], m[2], m[3]].filter(Boolean) as string[]
    if (words.some((w) => NAME_STOP.has(w))) continue
    out.add(words.join(' '))
  }
  return [...out]
}

/**
 * Names and quotations that the "what it means" section or the FAQs bring in although the body never gives them (25 Dec 2026
 * night check: "Ravi Kapoor's comments on responsible business practices" in an analysis, with no Ravi Kapoor anywhere else).
 * A name counts as given when any of its words of four or more letters appears in the body.
 */
export function newInAnalysisOrFaq(contentHtml: string, faqs: FaqItem[]): string[] {
  const split = splitAnalysis(contentHtml)
  const body = split ? split.rest : htmlToText(contentHtml)
  const lower = body.toLowerCase()
  const extra = [split?.text ?? '', ...faqs.map((f) => `${f.question} ${f.answer}`)].join('\n')
  const out: string[] = []
  for (const name of personLikeNames(extra)) {
    if (!name.split(' ').some((w) => w.length >= 4 && lower.includes(w.toLowerCase()))) out.push(name)
  }
  for (const m of extra.matchAll(/[“"]([^“”"]{12,300})[”"]/g)) {
    const q = m[1].trim().toLowerCase()
    if (!lower.includes(q.slice(0, 40))) out.push(`“${m[1].trim().slice(0, 60)}”`)
  }
  // 28 Dec 2026 watch: "the seventh police shooting since the BJP formed the government" only in "What it means".
  const bodyNumbers = numbersOf(body)
  for (const n of numbersOf(extra)) if (n !== '1' && n !== '2' && !bodyNumbers.has(n)) out.push(`the figure ${n.replace(/^ord/, '') + (n.startsWith('ord') ? 'th' : '')}`)
  // 28 Dec 2026 watch: "..., according to Superintendent of Police Iraj Raja" for a claim he never made. A point states a
  // consequence plainly; it does not put it in an official's mouth.
  for (const point of analysisPoints(contentHtml)) {
    const credit = creditedClaimNotInBody(point, body)
    if (credit) out.push(`"${credit}" (the analysis credits a claim the body does not give that person)`)
  }
  return out
}

const ORG_WORDS_RE = /\b(?:Administration|Ministry|Department|Directorate|Commission|Authority|Board|Council|Survey|Review|Report|Index|Bureau|Agency|Institute|Association|Federation|Corporation|Court|Bank|Government|Office|Organisation|Organization|Committee|Tribunal|Data)\b/

/** The points (list items and paragraphs) of the "what it means" section, as text. */
function analysisPoints(contentHtml: string): string[] {
  const parts = contentHtml.split(/(<h2\b[^>]*>[\s\S]*?<\/h2>)/i)
  for (let i = 1; i < parts.length; i += 2) {
    if (!ANALYSIS_HEADING_RE.test(htmlToText(parts[i]))) continue
    const section = parts[i + 1] ?? ''
    const items = [...section.matchAll(/<li\b[^>]*>([\s\S]*?)<\/li>/gi)].map((m) => htmlToText(m[1]))
    const paras = [...section.replace(/<li\b[\s\S]*?<\/li>/gi, '').matchAll(/<p\b[^>]*>([\s\S]*?)<\/p>/gi)].map((m) => htmlToText(m[1]))
    return [...items, ...paras].filter((x) => x.trim().length > 0)
  }
  return []
}

/**
 * A point that credits its claim to a named person ("according to Superintendent of Police Iraj Raja") although the body's
 * sentences about that person never say it: most of the claim's words are missing from them. A claim credited to a body,
 * a report or a survey ("as described by the Food Safety and Drug Administration") is not checked here.
 */
function creditedClaimNotInBody(point: string, bodyText: string): string | null {
  const m = point.match(ANALYSIS_ATTRIBUTION_RE)
  if (!m) return null
  if (ORG_WORDS_RE.test(m[0])) return null
  const name = personLikeNames(m[0])[0]
  if (!name) return null
  const surname = name.split(' ').pop() as string
  const sentences = sentencesOf(bodyText)
  const said: string[] = []
  sentences.forEach((x, i) => {
    if (x.includes(surname)) said.push(x, sentences[i + 1] ?? '', sentences[i + 2] ?? '')
  })
  const claim = point.replace(m[0], ' ')
  const words = [...contentWords(claim)].filter((w) => !GENERIC_WORDS.has(w) && !/^\d/.test(w))
  if (words.length < 3) return null
  const missing = novelWords(claim, said.join(' ')).length
  return missing / words.length > 0.5 ? m[0].trim() : null
}

const ANALYSIS_ATTRIBUTION_RE = /\b(?:according to|as (?:explained|outlined|stated|noted|described|said|claimed) (?:by|in))\s+[^,.;]{2,60}/i

/**
 * Inline links to another NewsEdition article on a bare place or an institution's name ("Uttar Pradesh", "West Bengal",
 * "Enforcement Directorate"): such text is in hundreds of unrelated stories, and the 25 Dec 2026 check found these links
 * pointing to stories about something else. The words stay; only the link goes. Links in "More on this story" are titles.
 */
export function unlinkBroadAnchors(html: string): { html: string; removed: number } {
  let removed = 0
  const out = html.replace(/<a\s+href="\/article\/[^"]*"[^>]*>([^<]{1,80})<\/a>/gi, (full, text: string) => {
    // Four words at most: the titles in "More on this story" are longer and stay linked.
    if (text.trim().split(/\s+/).length > 4) return full
    if (!(isBroadLinkText(text) || isPersonName(text) || !anchorFitsTarget(text, full))) return full
    removed += 1
    return text
  })
  return { html: out, removed }
}

/**
 * True when a short inline link's words appear in the address of the story it opens (29 Dec 2026: "Amroha" opened Shami's
 * voter registration story, "Uttar Pradesh elections" opened a Saifai story). A link whose words share nothing with the
 * other story's address is about something else, so its words stay and the link goes.
 */
function anchorFitsTarget(text: string, anchorHtml: string): boolean {
  const slug = anchorHtml.match(/href="\/article\/([^"]+)"/)?.[1] ?? ''
  const slugWords = slug.toLowerCase().split('-').filter(Boolean).map((w) => w.slice(0, 5))
  const words = text.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length >= 4 && /[a-z]/.test(w))
  if (words.length === 0) return true
  return words.some((w) => slugWords.includes(w.slice(0, 5)))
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
  const unlinked = unlinkBroadAnchors(content)
  if (unlinked.removed > 0) changes.push(`removed ${unlinked.removed} link(s) on a place or institution name`)
  content = unlinked.html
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
export function draftIssues(contentHtml: string, faqs: FaqItem[], summaries: string[] = []): string[] {
  const issues: string[] = []
  const body = htmlToText(contentHtml)
  const stray = summaryNumbersNotInBody(summaries, body)
  if (stray.length > 0) {
    issues.push(`The headline, excerpt or SEO description gives a number the article never gives (${stray.slice(0, 3).join(', ')}). Every number in them must be one the body states.`)
  }
  const meta = metaSourceHits(`${body}\n${faqs.map((f) => f.answer).join('\n')}`)
  if (meta.length > 0) {
    issues.push(`The article talks about its own sources instead of the news, for example: "${meta[0]}". Never mention "the reports", "accounts" or "sources", and never write that a detail was not mentioned or not specified: if a detail is not in the material, leave it out.`)
  }
  const analysis = analysisSection(contentHtml)
  if (analysis && analysis.points >= 2 && analysis.specific < 2) {
    issues.push(`The "${analysis.heading.slice(0, 60)}" section is generic: its points could sit under any story. Each point must name a concrete person, body, place, figure or date from the material and say what it means for them.`)
  }
  const foreign = foreignScriptWords(`${htmlToText(contentHtml)}\n${faqs.map((f) => `${f.question} ${f.answer}`).join('\n')}`)
  if (foreign.length > 0) {
    issues.push(`The article contains words in another script (${foreign.slice(0, 3).join(', ')}). Write everything in English; give a non-English name or term only in Latin letters, and only when the material uses it.`)
  }
  const outlets = knownOutletNames(`${htmlToText(contentHtml)}\n${faqs.map((f) => `${f.question} ${f.answer}`).join('\n')}`)
  if (outlets.length > 0) {
    issues.push(`The article names a news outlet (${outlets.slice(0, 3).join(', ')}). Never name a newspaper, channel or agency anywhere in the text, even as part of an event's or award's name: write "an awards event in Lucknow" instead.`)
  }
  const added = newInAnalysisOrFaq(contentHtml, faqs)
  if (added.length > 0) {
    issues.push(`The "what it means" section or the FAQs bring in what the article above never gives (${added.slice(0, 3).join('; ')}). Use only people, quotations and facts already in the body.`)
  }
  for (const fault of storyFaults(contentHtml, summaries)) issues.push(fault.long)
  if (analysis && analysis.speculative >= 2) {
    issues.push(`The "${analysis.heading.slice(0, 60)}" section guesses: ${analysis.speculative} of its ${analysis.points} points say "could", "may", "suggests" or "implies". Each point must state plainly a consequence that follows from facts already in the article (who is affected, what changes, from when), with no "could", "may", "might", "suggests" or "implies". A view on what happens next is given only as the words of the person who said it.`)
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
  /** Headline, excerpt and search description: their numbers must be the body's (28 Dec 2026). */
  summaries?: string[]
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
  else if (analysis.points >= 2 && analysis.speculative >= analysis.points) issues.push('"what it means" section is only guesses')
  const foreign = foreignScriptWords(`${htmlToText(g.html)}\n${g.faqs.map((f) => `${f.question} ${f.answer}`).join('\n')}`)
  if (foreign.length > 0) issues.push(`words in another script (${foreign.slice(0, 2).join(', ')})`)
  const added = newInAnalysisOrFaq(g.html.replace(/<div class="article-sources">[\s\S]*$/i, ''), g.faqs)
  if (added.length > 0) issues.push(`"what it means" or FAQs bring in what the body never gives (${added.slice(0, 2).join('; ')})`)
  const stray = summaryNumbersNotInBody(g.summaries ?? [], body)
  if (stray.length > 0) issues.push(`headline or description gives a number the article does not (${stray.slice(0, 2).join(', ')})`)
  for (const fault of storyFaults(g.html.replace(/<div class="article-sources">[\s\S]*$/i, ''), g.summaries ?? [])) issues.push(fault.short)
  if (g.faqs.length > MAX_GATE_FAQS) issues.push(`${g.faqs.length} FAQs (max ${MAX_GATE_FAQS})`)
  const kept = filterFaqs(g.faqs, body, MAX_GATE_FAQS).faqs.length
  if (g.faqs.length > 0 && kept < g.faqs.length) issues.push('FAQs repeat or go beyond the article')
  if (g.outletHits.length > 0) issues.push(`names a news outlet as a source (${g.outletHits[0].slice(0, 60)})`)
  else {
    const outlets = knownOutletNames(`${body}\n${g.faqs.map((f) => `${f.question} ${f.answer}`).join('\n')}`)
    if (outlets.length > 0) issues.push(`names a news outlet (${outlets.slice(0, 2).join(', ')})`)
  }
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

/** True when the stored article says its cover is an illustration (the line hideAiCoverLabel takes off the page). */
export function hasAiCoverLabel(html: string | null | undefined): boolean {
  return /Cover image:\s*AI-generated illustration/i.test(html ?? '')
}

/**
 * A cover caption without file-name leftovers: "File:", a numbered copy "(2)" or an extension (seen 24 Dec 2026), or a file's
 * running number at the end, as in "US Interest section Havana 4495" (1 Jan 2027). A trailing year ("Havana 2019") stays.
 */
export function cleanCaption(alt: string | null | undefined): string {
  return String(alt ?? '')
    .replace(/^\s*File:\s*/i, '')
    .replace(/\.(?:jpe?g|png|webp|gif|tiff?)\s*$/i, '')
    .replace(/\s*\(\d{1,3}\)\s*$/, '')
    .replace(/([A-Za-z])[\s_-]+(?!(?:19|20)\d{2}\s*$)\d{3,}\s*$/, '$1')
    .replace(/\s+/g, ' ')
    .trim()
}

/**
 * The year a licensed photo's caption dates it to, when that is two or more years before `now` and the story's title does not
 * name it (26 Dec 2026 night check: a Kinshasa floods article carried "Episcopal Conference of the Democratic Republic of the
 * Congo in Kinshasa December 2016"). Such a photo shows another event, so it is not used as the cover. Null when the caption is fine.
 */
export function staleCaptionYear(caption: string, title: string, now: Date = new Date()): number | null {
  const current = now.getUTCFullYear()
  for (const m of caption.matchAll(/\b(19\d{2}|20\d{2})\b/g)) {
    const year = Number(m[1])
    if (year <= current - 2 && !title.includes(m[1])) return year
  }
  return null
}

/**
 * Names of news outlets that must not appear in the article text, even inside an event's name (owner rule of 28 Nov 2026: no
 * source outlet names; 27 Dec 2026 night check: "the Hindustan Times Digital Streams Millennial Awards"). Case-sensitive, so
 * ordinary words ("mint", "express") do not count; short agency codes that are also other words (AP) are left out.
 */
const KNOWN_OUTLETS_RE = /\b(?:Hindustan Times|Times of India|The Times of India|Indian Express|The Indian Express|Financial Express|Economic Times|The Economic Times|Business Standard|Business Today|Hindu BusinessLine|The Hindu|Deccan Herald|Deccan Chronicle|The Tribune|The Telegraph|The Statesman|India Today|Aaj Tak|NDTV|News18|CNN-News18|Zee News|ABP News|Republic TV|TV9 Bharatvarsh|Dainik Jagran|Dainik Bhaskar|Amar Ujala|Navbharat Times|Jansatta|Lokmat|Manorama|Mathrubhumi|Moneycontrol|Livemint|Firstpost|ThePrint|The Print|The Wire|Scroll\.in|The Quint|News Laundry|Newslaundry|Outlook India|Press Trust of India|PTI|ANI|IANS|Reuters|Associated Press|Agence France-Presse|AFP|Bloomberg|BBC|CNN|Al Jazeera|The Guardian|New York Times|Washington Post|Wall Street Journal|Financial Times|Dawn|Khaleej Times|Gulf News)\b/g

/** Outlet names found in a text, each once. */
export function knownOutletNames(text: string): string[] {
  return [...new Set(text.match(KNOWN_OUTLETS_RE) ?? [])]
}

const ORDINAL_WORDS: Record<string, string> = {
  third: '3', fourth: '4', fifth: '5', sixth: '6', seventh: '7', eighth: '8', ninth: '9', tenth: '10', eleventh: '11', twelfth: '12',
}

const NUMBER_WORDS: Record<string, string> = {
  one: '1', two: '2', three: '3', four: '4', five: '5', six: '6', seven: '7', eight: '8', nine: '9', ten: '10', eleven: '11',
  twelve: '12', thirteen: '13', fourteen: '14', fifteen: '15', sixteen: '16', seventeen: '17', eighteen: '18', nineteen: '19', twenty: '20',
}

/** The numbers a text gives, as digits ("seven" and "7" are the same; commas dropped). Ordinals ("seventh", "7th") are kept apart as ord7. */
function numbersOf(text: string): Set<string> {
  const out = new Set<string>()
  for (const m of text.matchAll(/\d[\d,]*(?:\.\d+)?/g)) out.add(m[0].replace(/,/g, ''))
  for (const m of text.matchAll(/\b(\d+)(?:st|nd|rd|th)\b/g)) out.add(`ord${m[1]}`)
  for (const m of text.toLowerCase().matchAll(/\b(third|fourth|fifth|sixth|seventh|eighth|ninth|tenth|eleventh|twelfth)\b/g)) out.add(`ord${ORDINAL_WORDS[m[1]]}`)
  for (const m of text.toLowerCase().matchAll(/\b(one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty)\b/g)) out.add(NUMBER_WORDS[m[1]])
  return out
}

/**
 * Numbers that the headline, the search and share description or the excerpt give but the article itself never does (28 Dec
 * 2026: after the avalanche headline was corrected to seven dead, the description still said "kill 8"). The summary lines must
 * say what the article says.
 */
export function summaryNumbersNotInBody(summaries: string[], bodyText: string): string[] {
  const body = numbersOf(bodyText)
  const out = new Set<string>()
  for (const t of summaries) for (const n of numbersOf(t)) if (!body.has(n)) out.add(n.startsWith('ord') ? `${n.slice(3)}th` : n)
  return [...out]
}

// ---- 29 Dec 2026 watch: headlines that say more than the body, unnamed sources, headings that promise another place ----

const LINK_CLAIM_RE = /\b(?:linked to|tied to|ties to|links to|backed|behind|masterminded|plotted|funded by|working for)\b/i
const HEDGE_RE = /\b(?:alleged|allegedly|allege|alleges|accused|suspected|suspects?|police say|police said|claims?|claimed|says|said|denies|denied|probe|probed)\b/i
const BODY_HEDGE_RE = /\b(?:alleged|allegedly|accused of|suspected of|believed to|police believe|is said to|are said to|claimed|purportedly)\b/i

/**
 * A headline, excerpt or description that states as fact what the body gives only as an allegation (28 Dec 2026 watch:
 * "Two Held for ASI Joga Singh's Murder Linked to ISI-Backed Terror Network" while the body says the men are "accused of
 * being part of" it). Only link claims ("linked to", "backed", "behind") are checked, and only when the summary line has no
 * hedge of its own ("police say", "alleged", "accused").
 */
export function allegationAsFact(summaries: string[], bodyText: string): string | null {
  const lead = sentencesOf(bodyText).slice(0, 4).join(' ')
  if (!BODY_HEDGE_RE.test(lead)) return null
  for (const t of summaries) {
    const m = t.match(LINK_CLAIM_RE)
    if (m && !HEDGE_RE.test(t)) return t.slice(0, 90)
  }
  return null
}

const COUNT_WORDS: Record<string, number> = { three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, twelve: 12, fifteen: 15, twenty: 20 }

/**
 * A "Top 10" (or "10 best", "five biggest") headline over a body that does not set out that many items: fewer list items
 * and fewer subheadings than the number (29 Dec 2026: "Top 10 IPO Stories of 2026" with about five IPOs named).
 */
export function topNShortfall(title: string, contentHtml: string): string | null {
  const m = title.match(/\b(?:top|best|biggest|largest|worst)\s+(\d{1,2}|three|four|five|six|seven|eight|nine|ten|twelve|fifteen|twenty)\b|\b(\d{1,2}|five|seven|ten)\s+(?:best|biggest|largest|top|things|ways|reasons|stories|moments)\b/i)
  if (!m) return null
  const raw = (m[1] ?? m[2]).toLowerCase()
  const n = /^\d+$/.test(raw) ? Number(raw) : COUNT_WORDS[raw]
  if (!n || n < 3) return null
  const items = (contentHtml.match(/<li\b/gi) ?? []).length - (contentHtml.match(/<h2[^>]*>\s*More on this story/gi) ? 6 : 0)
  const heads = (contentHtml.match(/<h[23]\b/gi) ?? []).length
  return Math.max(items, heads) >= n ? null : `"${m[0]}" but the article does not set out ${n} items`
}

/**
 * A quotation or a figure credited only to unnamed "officials", "analysts" or "sources" (29 Dec 2026: the main Noida Sports
 * City quote under "Officials stated", "336 IPOs reviewed by analysts"). The owner's rule is official documents or named,
 * on-record people.
 */
export function unnamedSourceLines(bodyText: string): string[] {
  const out: string[] = []
  for (const sentence of sentencesOf(bodyText)) {
    const unnamed = /\b(?:officials?|analysts?|sources?|experts?|insiders?)\s+(?:said|stated|say|says|told|noted|added|claimed|reviewed)\b|\b(?:reviewed|compiled|estimated|tracked)\s+by\s+(?:analysts|experts|officials)\b|\baccording to (?:officials|analysts|sources|experts)\b/i
    if (!unnamed.test(sentence)) continue
    const quoted = /[“"][^”"]{15,}[”"]/.test(sentence)
    const compiled = /\b(?:reviewed|compiled|estimated|tracked)\s+by\s+(?:analysts|experts|officials)\b/i.test(sentence)
    if (quoted || compiled) out.push(sentence.slice(0, 100))
  }
  return out
}

/**
 * A subheading that names a place the section under it never mentions, while the section is about other places
 * (29 Dec 2026: "How officials described the recent Zaporizhzhia attacks" over Sumy, Kharkiv and Belgorod). "What it means"
 * and "What happens next" headings are not checked: they name the story, not a section's place.
 */
export function headingPlaceMismatch(contentHtml: string, title: string): string | null {
  const parts = contentHtml.split(/(<h2\b[^>]*>[\s\S]*?<\/h2>)/i)
  const titleWords = new Set(title.split(/[^A-Za-z]+/).filter((w) => /^[A-Z][a-z]{4,}$/.test(w)))
  for (let i = 1; i < parts.length; i += 2) {
    const heading = htmlToText(parts[i])
    if (ANALYSIS_HEADING_RE.test(heading) || /^\s*(?:what happens next|what comes next|what next|more on this story|further reading|frequently asked)/i.test(heading)) continue
    const section = htmlToText(parts[i + 1] ?? '')
    // Only a place named as the scene of an event ("the Zaporizhzhia attacks", "the Kupwara avalanche").
    for (const m of heading.matchAll(/\b([A-Z][a-z]{4,})\s+(?:attacks?|strikes?|blasts?|region|city|district|floods?|violence|avalanches?|clashes|shelling)\b/g)) {
      const w = m[1]
      if (!titleWords.has(w) || NAME_STOP.has(w)) continue
      if (!section.includes(w) && section.length > 200) return `"${heading.slice(0, 70)}" never mentions ${w} in its section`
    }
  }
  return null
}

/**
 * The 29 Dec 2026 checks together, each with a short line for the gate's log and a longer one telling the writer what to fix.
 * `summaries` starts with the headline. The body is read without the "More on this story" list.
 */
export function storyFaults(contentHtml: string, summaries: string[]): { short: string; long: string }[] {
  const html = contentHtml.replace(/<h2[^>]*>\s*More on this story[\s\S]*$/i, '')
  const body = htmlToText(html)
  const title = summaries[0] ?? ''
  const out: { short: string; long: string }[] = []
  const alleged = allegationAsFact(summaries.filter(Boolean), body)
  if (alleged) out.push({ short: `headline or description states an allegation as fact ("${alleged.slice(0, 60)}")`, long: `The headline, excerpt or description states as fact what the body gives only as an allegation ("${alleged}"). Keep it an allegation there too: "police say", "accused of", "alleged".` })
  const topN = title ? topNShortfall(title, html) : null
  if (topN) out.push({ short: topN, long: `The headline promises a list the article does not deliver (${topN}). Either cover every item the headline counts or drop the number from the headline.` })
  const unnamed = unnamedSourceLines(body)
  if (unnamed.length > 0) out.push({ short: `quote or figure from unnamed officials or analysts ("${unnamed[0].slice(0, 60)}")`, long: `A quotation or figure is credited only to unnamed officials, analysts or sources ("${unnamed[0]}"). Name who said it, with their post, or leave it out.` })
  const quoted = summaryQuotesNotInBody(summaries.filter(Boolean), body)
  if (quoted.length > 0) out.push({ short: `headline or description quotes words the body never gives ("${quoted[0]}")`, long: `The headline, excerpt or description quotes words that appear nowhere in the article ("${quoted.join('", "')}"). Quote only words the body gives, or drop the quotation marks and say it plainly.` })
  const crowd = title ? peopleCountOverPopulation(title, body) : null
  if (crowd) out.push({ short: `count of people larger than the population (${crowd})`, long: `A count of people is larger than the population it could cover (${crowd}). Give the figure exactly as an official gave it, with who gave it, or leave it out.` })
  const heading = title ? headingPlaceMismatch(html, title) : null
  if (heading) out.push({ short: `subheading names a place its section never covers (${heading.slice(0, 70)})`, long: `A subheading promises one place and its section is about others (${heading}). Make each subheading say what its own section covers.` })
  return out
}

// ---- 30 Dec 2026 watch: honours the material never gives, counts larger than a state, quoted headline words ----

const HONOUR_RE = /\b(?:Nobel (?:laureate|Prize[- ]winn(?:er|ing))|Nobel-winning|Bharat Ratna|Padma (?:Shri|Shree|Bhushan|Vibhushan)(?: awardee| recipient)?|Magsaysay (?:Award )?(?:winner|awardee)|Pulitzer(?: Prize)?[- ]winn(?:er|ing)|Oscar[- ]winn(?:er|ing)|Booker[- ]winn(?:er|ing)|Fields Medal(?:ist|list)?|Param Vir Chakra)\b/gi

/**
 * Honours and titles the writer gave someone although the material never does (30 Dec 2026: "Francis Halzen, a leading
 * neutrino scientist and Nobel laureate"). Checked against the reports and documents the article was built on.
 */
export function honoursNotInSource(articleText: string, sourceText: string): string[] {
  const src = sourceText.toLowerCase()
  const out = new Set<string>()
  for (const m of articleText.matchAll(HONOUR_RE)) {
    const key = m[0].toLowerCase().split(/[\s-]/)[0]
    if (!src.includes(key)) out.add(m[0])
  }
  return [...out]
}

// Rough populations in crore (2026 projections, rounded up): an upper bound only, so "42 crore beneficiaries" in a
// Telangana story (about 4 crore people) is caught.
const STATE_CRORE: Record<string, number> = {
  'Uttar Pradesh': 25, Bihar: 14, Maharashtra: 13.5, 'West Bengal': 10.5, 'Madhya Pradesh': 9, Rajasthan: 8.5, 'Tamil Nadu': 8, Gujarat: 7.5,
  Karnataka: 7, 'Andhra Pradesh': 5.5, Odisha: 5, Telangana: 4, Kerala: 3.7, Jharkhand: 4.2, Assam: 3.7, Punjab: 3.2, Chhattisgarh: 3.1,
  Haryana: 3.1, Delhi: 2.3, 'Jammu and Kashmir': 1.4, Uttarakhand: 1.2, 'Himachal Pradesh': 0.8, Tripura: 0.45, Meghalaya: 0.35,
  Manipur: 0.35, Nagaland: 0.25, Goa: 0.17, 'Arunachal Pradesh': 0.17, Mizoram: 0.13, Sikkim: 0.07,
}

/**
 * A count of people ("42 crore beneficiaries") larger than the population of the only state the headline names, or larger
 * than India's for a national story. The figure is plainly wrong, so it goes back to the writer (or is flagged at night).
 */
export function peopleCountOverPopulation(title: string, bodyText: string): string | null {
  const states = Object.keys(STATE_CRORE).filter((st) => title.includes(st))
  const limit = states.length === 1 ? STATE_CRORE[states[0]] * 1.2 : 150
  for (const m of bodyText.matchAll(/\b(\d+(?:\.\d+)?)\s*crore\s+(?:people|persons|residents|beneficiaries|citizens|voters|farmers|households|families|consumers|users|children|women)\b/gi)) {
    if (Number(m[1]) > limit) return `${m[0]}${states.length === 1 ? ` in a ${states[0]} story` : ''}`
  }
  return null
}

/**
 * Words the headline, excerpt or description quote ("Rijiju Calls Congress 'Anarchic'") that the body never gives
 * (30 Dec 2026). A quotation in a summary line must come from the article.
 */
export function summaryQuotesNotInBody(summaries: string[], bodyText: string): string[] {
  const body = bodyText.toLowerCase().replace(/[‘’]/g, "'")
  const out: string[] = []
  for (const t of summaries) {
    for (const m of t.matchAll(/(?:^|[\s(])['‘"“]([^'’"”]{3,60})['’"”](?=[\s,.:;!?)]|$)/g)) {
      const q = m[1].trim().toLowerCase()
      if (!q || body.includes(q)) continue
      // A headline may shorten a quote ("force like never seen" for "force like they've never seen"): it passes when one
      // sentence of the body has all its words.
      const words = q.split(/[^a-z0-9']+/).filter(Boolean)
      if (sentencesOf(body).some((x) => words.every((w) => x.includes(w)))) continue
      out.push(m[1].trim())
    }
  }
  return [...new Set(out)]
}
