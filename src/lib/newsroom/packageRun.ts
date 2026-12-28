import 'server-only'
import { and, desc, eq, gte } from 'drizzle-orm'
import { db } from '@/lib/db'
import { articles, categories } from '@/lib/db/schema'
import { getSetting, setSetting } from '@/lib/settings'
import { askJson } from '@/lib/social/xwriter'
import { buildPackagePrompt, buildVerifyPrompt, checkPackage, govSourcePages, packageMessages, packageRetryNote, packageWords, parsePackage, parseVerify, type NewsPackage } from './package'
import { NEWSROOM_MAX_AGE_MS, addNewsroomEntry, parseNewsroomLog, pickNewsroomRows, storyText, type NewsroomRow } from './script'
import { NEWSROOM_LOG_KEY } from './run'

const siteUrl = () => (process.env.NEXT_PUBLIC_SITE_URL || 'https://newsedition.in').replace(/\/$/, '')

/** How long one writer call may take, and how long the whole route may spend (it may run 300 s). */
const CALL_MS = 90_000
const BUDGET_MS = 270_000
const MIN_CALL_MS = 25_000

export interface PackageStory {
  articleId: number
  slug: string
  url: string
  /** IST publication date of the story, for the date line. */
  publishedAt: string | null
  pkg: NewsPackage
  words: ReturnType<typeof packageWords>
  /** The story's own source pages on PIB or the PMO site, where the workflow may take a photo (lib/newsroom/package.ts). */
  govPages: string[]
}

async function writePackage(row: NewsroomRow, deadline: number): Promise<{ pkg: NewsPackage | null; issues: string[] }> {
  const text = storyText(row.content)
  const messages = packageMessages(buildPackagePrompt({ title: row.title, text, categoryName: row.categoryName }))
  let issues: string[] = []
  for (let attempt = 0; attempt < 3; attempt++) {
    const left = deadline - Date.now()
    if (left < MIN_CALL_MS) return { pkg: null, issues: [...issues, 'no time left for the writer'] }
    const raw = await askJson(messages, 3200, Math.min(CALL_MS, left))
    if (!raw) return { pkg: null, issues: ['the writer did not answer'] }
    let parsed: unknown = null
    try {
      parsed = JSON.parse(raw)
    } catch {
      /* not JSON */
    }
    const pkg = parsePackage(parsed)
    issues = pkg ? checkPackage(pkg, { text: `${row.title}\n${text}` }) : ['the answer was not a package']
    if (pkg && issues.length === 0) {
      // A second reader checks every line against the story; the last try's findings stop the story.
      const checked = await askJson(buildVerifyPrompt(pkg, `${row.title}\n${text}`), 900, Math.max(MIN_CALL_MS, Math.min(45_000, deadline - Date.now() - 5_000)))
      let verdict: unknown = null
      try {
        verdict = checked ? JSON.parse(checked) : null
      } catch {
        /* not JSON */
      }
      issues = verdict ? parseVerify(verdict, pkg) : ['the fact check did not answer']
      if (issues.length === 0) return { pkg, issues }
    }
    messages.push({ role: 'assistant', content: raw }, { role: 'user', content: packageRetryNote(issues) })
  }
  return { pkg: null, issues }
}

/**
 * The next story and its checked 3D package script, or why there is none. It picks from the same newsroom log as the
 * old videos, so a story never gets two videos; a real run reserves the story, a test run reserves nothing.
 */
export async function newsroomPackage(opts: { test?: boolean; now?: Date } = {}): Promise<{ skip: string } | { story: PackageStory }> {
  const now = opts.now ?? new Date()
  if (!process.env.OPENAI_API_KEY) return { skip: 'OPENAI_API_KEY is not set' }
  const rows: NewsroomRow[] = await db
    .select({
      id: articles.id, slug: articles.slug, title: articles.title, excerpt: articles.excerpt, content: articles.content,
      isBreaking: articles.isBreaking, isFeatured: articles.isFeatured, publishedAt: articles.publishedAt,
      categorySlug: categories.slug, categoryName: categories.name,
    })
    .from(articles)
    .leftJoin(categories, eq(articles.categoryId, categories.id))
    .where(and(eq(articles.status, 'published'), gte(articles.publishedAt, new Date(now.getTime() - NEWSROOM_MAX_AGE_MS))))
    .orderBy(desc(articles.publishedAt))
    .limit(80)
  const log = parseNewsroomLog(await getSetting(NEWSROOM_LOG_KEY))
  const picks = pickNewsroomRows(rows, log, now, 4, 'hi')
  if (picks.length === 0) return { skip: 'no recent story that suits a video' }
  const tried: string[] = []
  const deadline = Date.now() + BUDGET_MS
  for (const row of picks) {
    if (deadline - Date.now() < MIN_CALL_MS) break
    const { pkg, issues } = await writePackage(row, deadline)
    if (!pkg) {
      tried.push(`${row.slug}: ${issues.slice(0, 3).join('; ')}`)
      continue
    }
    const url = `${siteUrl()}/article/${row.slug}`
    if (!opts.test) {
      const fresh = parseNewsroomLog(await getSetting(NEWSROOM_LOG_KEY))
      await setSetting(NEWSROOM_LOG_KEY, JSON.stringify(addNewsroomEntry(fresh, { articleId: row.id, slug: row.slug, lang: 'hi', at: now.toISOString(), title: pkg.title })))
    }
    return { story: { articleId: row.id, slug: row.slug, url, publishedAt: row.publishedAt ? row.publishedAt.toISOString() : null, pkg, words: packageWords(pkg, url), govPages: govSourcePages(row.content) } }
  }
  return { skip: `no package passed the checks (${tried.join(' | ').slice(0, 600)})` }
}
