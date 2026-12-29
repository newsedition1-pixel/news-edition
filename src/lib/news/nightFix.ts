/**
 * The nightly quality fix (owner 25 Dec 2026: "Raat wala check tum khud fix kr diya kro automatic .. mujhse poochne ki jaroorat nahi
 * hai .. me allow krta hu"). Every night the site re-checks the automatic articles published in the last day with the same rules as
 * the publish gate (contentFix.ts) and repairs what can be repaired without writing anything new: no model call, no new fact or
 * figure. Whatever cannot be repaired that way moves the article to draft (never deleted). The route keeps the old version so an
 * editor can restore it. Pure and unit-tested.
 */
import { storyFaults,
  analysisSection,
  cleanStoredArticle,
  filterFaqs,
  foreignScriptWords,
  metaSourceHits,
  newInAnalysisOrFaq,
  type FaqItem,
} from './contentFix'
import { isPersonName } from './links'
import { ANALYSIS_HEADING_RE, htmlToText } from './quality'

/** Fewer words than this after the repairs, and the article goes to draft (the publish gate's floor). */
export const NIGHT_MIN_WORDS = 400

export interface NightInput {
  title: string
  content: string
  faqs: FaqItem[] | null
  excerpt?: string | null
  seoDescription?: string | null
}

export interface NightResult {
  content: string
  faqs: FaqItem[] | null
  /** What was repaired, in plain words, for the admin log. */
  changes: string[]
  /** What could not be repaired: when any is left, the article goes to draft. */
  remaining: string[]
  /** Faults that need an editor's words (a headline stating an allegation as fact, a "Top 10" over fewer items, an unnamed
   * source, a subheading about another place): logged for the next quality check, the article stays as it is. */
  flags: string[]
}

const SOURCES_RE = /<div class="article-sources">[\s\S]*$/i

/** The "what it means" section (its heading and everything up to the next heading), removed. */
function removeAnalysis(body: string): string {
  const parts = body.split(/(<h2\b[^>]*>[\s\S]*?<\/h2>)/i)
  for (let i = 1; i < parts.length; i += 2) {
    if (!ANALYSIS_HEADING_RE.test(htmlToText(parts[i]))) continue
    parts.splice(i, 2)
    return parts.join('')
  }
  return body
}

/** Why the "what it means" section fails the gate's rules, or null when it passes. */
function analysisFault(body: string, title: string): string | null {
  const a = analysisSection(body)
  if (!a || a.points === 0) return null
  const sectionHtml = body.split(/(<h2\b[^>]*>[\s\S]*?<\/h2>)/i)
  let text = ''
  for (let i = 1; i < sectionHtml.length; i += 2) {
    if (ANALYSIS_HEADING_RE.test(htmlToText(sectionHtml[i]))) { text = `${htmlToText(sectionHtml[i])}\n${htmlToText(sectionHtml[i + 1] ?? '')}`; break }
  }
  if (foreignScriptWords(text).length > 0) return `words in another script (${foreignScriptWords(text).slice(0, 2).join(', ')})`
  const added = newInAnalysisOrFaq(body, [])
  if (added.length > 0) return `names or quotes found nowhere else (${added.slice(0, 2).join('; ')})`
  if (a.points >= 2 && a.speculative >= 2) return 'guesses ("could", "may", "suggests")'
  if (a.specific < 2) return `generic points (nothing concrete about "${title.slice(0, 50)}")`
  return null
}

/** Inline links on a person's name ("Suvendu Adhikari") that open another day's story: the words stay, the link goes. */
function unlinkPersonNames(html: string): { html: string; removed: number } {
  let removed = 0
  const out = html.replace(/<a\s+href="\/article\/[^"]*"[^>]*>([^<]{1,60})<\/a>/gi, (full, text: string) => {
    if (!isPersonName(text)) return full
    removed += 1
    return text
  })
  return { html: out, removed }
}

/**
 * Repairs one published automatic article by the publish gate's rules, writing nothing new:
 * - the fixes the article page already applies (literal "\n", "the reports do not say" lines, place and institution links,
 *   the old related block, weak FAQs), now saved;
 * - links on a person's name removed;
 * - a "what it means" section with another script, a name or quote found nowhere else, guesses or nothing concrete, removed;
 * - FAQs with another script or a name or quote the body never gives, removed (fewer than two left: none).
 * What is still wrong (another script in the body, "the reports" lines that could not be cut, fewer than 400 words) is
 * returned in `remaining`.
 */
export function nightRepair(a: NightInput): NightResult {
  const sources = a.content.match(SOURCES_RE)?.[0] ?? ''
  let body = a.content.slice(0, a.content.length - sources.length)
  const changes: string[] = []

  const cleaned = cleanStoredArticle({ content: body, faqs: a.faqs }, { dropRelated: true })
  changes.push(...cleaned.changes)
  body = cleaned.content
  let faqs = cleaned.faqs

  const people = unlinkPersonNames(body)
  if (people.removed > 0) changes.push(`removed ${people.removed} link(s) on a person's name`)
  body = people.html

  const fault = analysisFault(body, a.title)
  if (fault) {
    body = removeAnalysis(body)
    changes.push(`removed the "what it means" section: ${fault}`)
  }

  if (faqs && faqs.length > 0) {
    const kept = faqs.filter((f) => foreignScriptWords(`${f.question} ${f.answer}`).length === 0 && newInAnalysisOrFaq(body, [f]).length === 0)
    const final = kept.length >= 2 ? filterFaqs(kept, htmlToText(body), 3).faqs : []
    if (final.length < faqs.length) changes.push(`dropped ${faqs.length - final.length} FAQ(s) that went beyond the article`)
    faqs = final.length > 0 ? final : null
  }

  const text = htmlToText(body)
  const remaining: string[] = []
  const foreign = foreignScriptWords(`${a.title}\n${text}`)
  if (foreign.length > 0) remaining.push(`words in another script (${foreign.slice(0, 2).join(', ')})`)
  const meta = metaSourceHits(text)
  if (meta.length > 0) remaining.push(`talks about "the reports" (${meta.length} line(s))`)
  const words = text.split(/\s+/).filter(Boolean).length
  if (words < NIGHT_MIN_WORDS) remaining.push(`only ${words} words`)

  const flags = storyFaults(body, [a.title, a.excerpt ?? '', a.seoDescription ?? '']).map((f) => f.short)
  return { content: `${body}${sources}`, faqs, changes, remaining, flags }
}

/** One night's record of one article, shown in Admin > News Automation. */
export interface NightLogEntry {
  at: string
  slug: string
  title: string
  changes: string[]
  remaining: string[]
  /** Left for an editor (see NightResult.flags); older entries have none. */
  flags?: string[]
  drafted: boolean
}

/** The old version of a changed article, so an editor can put it back (GET /api/cron/night-fix?restore=<slug>). */
export interface NightBackup {
  id: number
  slug: string
  at: string
  status: string
  content: string
  faqs: FaqItem[] | null
}

export const NIGHT_LOG_KEY = 'night_fix_log'
export const NIGHT_BACKUP_KEY = 'night_fix_backups'
export const NIGHT_LOG_MAX = 80
export const NIGHT_BACKUP_MAX = 60

export function parseList<T>(raw: string | null, ok: (v: unknown) => boolean): T[] {
  if (!raw) return []
  try {
    const v = JSON.parse(raw) as unknown
    return Array.isArray(v) ? (v.filter(ok) as T[]) : []
  } catch {
    return []
  }
}

export const isNightLogEntry = (v: unknown): boolean => !!v && typeof v === 'object' && typeof (v as NightLogEntry).slug === 'string' && Array.isArray((v as NightLogEntry).changes)
export const isNightBackup = (v: unknown): boolean => !!v && typeof v === 'object' && typeof (v as NightBackup).id === 'number' && typeof (v as NightBackup).content === 'string'

/** Newest first, capped. */
export function addNewest<T>(list: T[], items: T[], max: number): T[] {
  return [...items, ...list].slice(0, max)
}
