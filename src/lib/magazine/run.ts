import 'server-only'
import { and, desc, eq, gte, inArray, lt } from 'drizzle-orm'
import nodemailer from 'nodemailer'
import { generateClientTokenFromReadWriteToken } from '@vercel/blob/client'
import { db } from '@/lib/db'
import { articles, categories, users } from '@/lib/db/schema'
import { htmlToText } from '@/lib/seo'
import { isReasoningModel, textModel } from '@/lib/ai/textModels'
import { getSetting, setSetting } from '@/lib/settings'
import {
  addIssue, checkPhotoSlot, checkStory, issueMeta, isMagazineCoverPath, isMagazinePath, MAGAZINE_ISSUES_KEY, monthWindow, normalise, parseIssues,
  quoteInSource, SECTION_PAGES, SECTIONS, STORY_COUNT, type MagazineIssue, type Section, type Story,
} from './issue'

/** The writer. The magazine is read in print, so a stronger model can be set here (MAGAZINE_MODEL) without touching the site's articles. */
const MODEL = textModel('writer', process.env.MAGAZINE_MODEL, process.env.OPENAI_TEXT_MODEL)

type Msg = { role: 'system' | 'user'; content: string }

async function ask(messages: Msg[], maxTokens: number): Promise<Record<string, unknown> | null> {
  const key = process.env.OPENAI_API_KEY
  if (!key) throw new Error('OPENAI_API_KEY is not set')
  const params = isReasoningModel(MODEL) ? { max_completion_tokens: maxTokens + 4000, reasoning_effort: 'low' } : { temperature: 0.4, max_tokens: maxTokens }
  for (let attempt = 0; attempt < 2; attempt++) {
    const res = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
      body: JSON.stringify({ model: MODEL, messages, response_format: { type: 'json_object' }, ...params }),
      signal: AbortSignal.timeout(170_000),
    }).catch(() => null)
    if (!res?.ok) continue
    const data = (await res.json()) as { choices?: { message?: { content?: string | null } }[] }
    try {
      return JSON.parse(data.choices?.[0]?.message?.content ?? '')
    } catch {
      /* try once more */
    }
  }
  return null
}

const SECTION_NAMES: Record<Section, string> = {
  up: 'Uttar Pradesh (politics, governance, crime, economy of UP)', india: 'India (other states and national news)', world: 'World',
  economy: 'Economy (business, trade, markets)', sport: 'Sport', technology: 'Technology', culture: 'Screen (films, TV, culture)',
}

const STYLE = `You write for News Edition's monthly print magazine, in British English, for readers in India (many in Uttar Pradesh).
Rules you never break:
- Use only facts, numbers, names, dates and quotes that are in the source articles given to you. Never add facts from memory.
- A politician's or official's claim is reported as their claim ("he said", "he alleged"), never as fact.
- A direct quote is copied word for word from the source, inside curly quotes. If there is no quote in the source, use none.
- Never name a news outlet, wire agency, channel or newspaper as a source. People, officials, courts and organisations by name are fine.
- No mention of AI, of how the piece was written, of "sources said", or of the website.
- Write like a quality weekly magazine: a strong, concrete opening, short paragraphs, plain words, no clichés, no hype.
- Indian number style (lakh, crore, ₹) where the source uses it.`

export interface SourceArticle {
  id: number
  title: string
  category: string | null
  views: number
  publishedAt: string
  excerpt: string
  isBreaking: boolean
}

/** The month's published articles, most read first (at most 150), for the planner. */
export async function monthArticles(month: string): Promise<SourceArticle[]> {
  const { from, to } = monthWindow(month)
  const rows = await db
    .select({ id: articles.id, title: articles.title, excerpt: articles.excerpt, views: articles.viewCount, publishedAt: articles.publishedAt, isBreaking: articles.isBreaking, category: categories.slug })
    .from(articles)
    .leftJoin(categories, eq(articles.categoryId, categories.id))
    .where(and(eq(articles.status, 'published'), gte(articles.publishedAt, from), lt(articles.publishedAt, to)))
    .orderBy(desc(articles.viewCount), desc(articles.publishedAt))
    .limit(150)
  return rows.map((r) => ({ id: r.id, title: r.title, category: r.category, views: r.views, publishedAt: r.publishedAt?.toISOString() ?? '', excerpt: (r.excerpt ?? '').slice(0, 220), isBreaking: r.isBreaking }))
}

async function articleTexts(ids: number[]): Promise<{ id: number; title: string; date: string; text: string }[]> {
  if (!ids.length) return []
  const rows = await db.select({ id: articles.id, title: articles.title, content: articles.content, publishedAt: articles.publishedAt }).from(articles).where(inArray(articles.id, ids.slice(0, 3)))
  return rows.map((r) => ({ id: r.id, title: r.title, date: r.publishedAt?.toISOString().slice(0, 10) ?? '', text: htmlToText(r.content).slice(0, 7000) }))
}

export interface PlanItem { section: Section; ids: number[]; angle: string }

/** Picks the 31 stories of the issue from the month's articles: the biggest and most read, UP first, one event per page. */
export async function planIssue(month: string): Promise<{ items: PlanItem[]; reserve: PlanItem[]; candidates: number }> {
  const list = await monthArticles(month)
  if (list.length < STORY_COUNT) throw new Error(`only ${list.length} published articles in ${month}`)
  const meta = issueMeta(month)
  const lines = list.map((a) => `${a.id} | ${a.category ?? '-'} | ${a.views} views | ${a.publishedAt.slice(0, 10)}${a.isBreaking ? ' | breaking' : ''} | ${a.title}`).join('\n')
  const quota = SECTIONS.map((s) => `${s}: ${SECTION_PAGES[s]} (${SECTION_NAMES[s]})`).join('\n')
  const out = await ask([
    { role: 'system', content: `${STYLE}\nYou are the magazine's editor planning the ${meta.label} issue.` },
    { role: 'user', content: `Plan exactly ${STORY_COUNT} story pages from the articles below (id | category | views | date | title).
Pages per section (you may move at most one page between two sections; total stays ${STORY_COUNT}):
${quota}
Choose the month's most important and most read stories, the ones a reader keeps a magazine for: big decisions, elections and politics, tragedies, deals, verdicts, records, sport results. Prefer stories with numbers and named people. Each page is one event or theme; if several articles cover the same event, put up to 3 of their ids together on one page. No event on two pages. Skip minor crime, celebrity gossip and routine announcements unless they were very widely read.
Order the pages inside each section from biggest to smallest. The first "up" page is the cover story.
Return JSON: {"pages":[{"section":"up","ids":[123,456],"angle":"one line on what the page is about"}]}

${lines}` },
  ], 3500)
  const known = new Set(list.map((a) => a.id))
  const used = new Set<number>()
  const items: PlanItem[] = []
  for (const p of (Array.isArray(out?.pages) ? out.pages : []) as Record<string, unknown>[]) {
    const section = SECTIONS.includes(p.section as Section) ? (p.section as Section) : null
    const ids = (Array.isArray(p.ids) ? p.ids : []).map(Number).filter((id) => known.has(id) && !used.has(id)).slice(0, 3)
    if (!section || !ids.length) continue
    ids.forEach((id) => used.add(id))
    items.push({ section, ids, angle: typeof p.angle === 'string' ? p.angle.slice(0, 200) : '' })
  }
  // Fill any gap with the most read articles not yet used, in the sections that are short.
  for (const s of SECTIONS) {
    let have = items.filter((i) => i.section === s).length
    for (const a of list) {
      if (have >= SECTION_PAGES[s] - 1 || items.length >= STORY_COUNT) break
      if (used.has(a.id) || sectionOf(a.category) !== s) continue
      used.add(a.id)
      items.push({ section: s, ids: [a.id], angle: a.title })
      have++
    }
  }
  for (const a of list) {
    if (items.length >= STORY_COUNT) break
    if (used.has(a.id)) continue
    used.add(a.id)
    items.push({ section: sectionOf(a.category), ids: [a.id], angle: a.title })
  }
  items.sort((a, b) => SECTIONS.indexOf(a.section) - SECTIONS.indexOf(b.section))
  const picked = items.slice(0, STORY_COUNT)
  const taken = new Set(picked.flatMap((i) => i.ids))
  // Spare pages, most read first, for a page whose writing does not pass the checks.
  const reserve = list.filter((a) => !taken.has(a.id)).slice(0, 10).map((a) => ({ section: sectionOf(a.category), ids: [a.id], angle: a.title }))
  return { items: picked, reserve, candidates: list.length }
}

function sectionOf(cat: string | null): Section {
  const c = cat ?? ''
  if (/uttar-pradesh/.test(c)) return 'up'
  if (/world/.test(c)) return 'world'
  if (/business|economy|market/.test(c)) return 'economy'
  if (/sport/.test(c)) return 'sport'
  if (/tech/.test(c)) return 'technology'
  if (/entertain/.test(c)) return 'culture'
  return 'india'
}

/** One story page, written from its source articles and checked (quotes, outlet names, length). */
export async function writeStory(month: string, item: PlanItem, pageId: string, cover: boolean): Promise<{ story: Story | null; photo: ReturnType<typeof checkPhotoSlot>; issues: string[] }> {
  const src = await articleTexts(item.ids)
  if (!src.length) return { story: null, photo: null, issues: ['source articles not found'] }
  const meta = issueMeta(month)
  const sourceText = src.map((a) => `ARTICLE ${a.id} (${a.date}): ${a.title}\n${a.text}`).join('\n\n')
  const out = await ask([
    { role: 'system', content: STYLE },
    { role: 'user', content: `Write one ${cover ? 'COVER STORY ' : ''}page of the ${meta.label} issue, section "${SECTION_NAMES[item.section]}". Angle: ${item.angle}
Length: 380 to 470 words of body text in 5 to 7 paragraphs, with 2 or 3 short sub-headings between them. The page also carries a photo and a small fact box.
Return JSON:
{"kicker":"Section · Topic, 2-5 words","headline":"max 80 characters, specific, no question marks","standfirst":"one or two sentences, max 220 characters",
"toc":"max 60 characters, for the contents page",
"body":["paragraph", {"h":"SUB-HEADING, max 4 words"}, "paragraph", ...],
"factbox":{"title":"max 4 words","rows":[["label","value"], ...3 to 5 rows, values copied from the source]},
"quote":{"text":"a short direct quote copied exactly from the source","by":"Name, role"} or null,
"photo":{"person":"full name of the one public figure the story is about"} OR {"categories":["Wikimedia Commons category of the place or building the story is set in, e.g. Har Ki Pauri"],"search":["2-4 words"],"must":["one or two words the photo's title must contain"]},
"caption":"what the photo shows, e.g. 'Chief Minister Yogi Adityanath.' or 'Har Ki Pauri on the Ganga in Haridwar.' (no event, no date)"}
For the photo, prefer a well-known place, building or landmark linked to the story; use a person only when the story is mainly about that one person.

SOURCE ARTICLES:
${sourceText}` },
  ], 2200)
  const { story, issues } = checkStory(out, pageId, item.section, sourceText)
  if (story) story.sources = src.map((a) => a.id)
  const photo = checkPhotoSlot(out?.photo, pageId)
  if (story && photo) {
    story.photo = pageId
    story.caption = story.caption ? `${story.caption.replace(/\.?$/, '.')} File photo.` : 'File photo.'
  }
  return { story, photo, issues }
}

/** The front and back matter (editor's note, month at a glance, numbers, quotes, quiz, next month) from the written stories only. */
export async function writeFront(month: string, stories: Story[]): Promise<Record<string, unknown>> {
  const meta = issueMeta(month)
  const text = stories.map((s) => `[${s.id}] (${s.section}) ${s.headline}\n${s.standfirst}\n${s.body.filter((b) => typeof b === 'string').join(' ')}\n${s.factbox ? s.factbox.rows.map((r) => r.join(': ')).join('; ') : ''}${s.quote ? `\nQUOTE: “${s.quote.text}” — ${s.quote.by}` : ''}`).join('\n\n')
  const out = await ask([
    { role: 'system', content: STYLE },
    { role: 'user', content: `These are the ${STORY_COUNT} stories of the ${meta.label} issue. Using ONLY what they say, return JSON:
{"editors_note":["3 paragraphs, 45-65 words each: the month in UP first, then India, then the world; the last ends with: This edition follows the stories that mattered between ${meta.period.replace('–', ' and ').replace(/ \w+ \d{4}$/, '')} ${meta.label.split(' ')[0]} — with context, numbers and a short look ahead."],
"glance":[{"day":13,"beat":"india","date":"13 Dec","text":"max 110 characters"}  ...14 to 16 items in date order, one per day at most, beats: up india world economy sport technology culture],
"numbers":[{"value":"₹1.84 lakh cr","label":"max 70 characters","beat":"economy"} ...exactly 12, each value copied from a story],
"quotes":[{"text":"copied exactly from a QUOTE line or a quoted sentence in a story","by":"Name","role":"max 45 characters"} ...6 to 8],
"quiz":[{"q":"question","a":"short answer","ref":"story id in brackets"} ...exactly 10],
"watch":[{"date":"e.g. 'Early Jan' or '10 Jul 2027'","text":"max 110 characters, a dated next step named in a story"} ...6 to 8],
"stop_press":"one or two sentences on the latest development in one story, with (see {page:storyid})"}

STORIES:
${text}` },
  ], 3500)
  if (!out) throw new Error('front matter: no answer from the writer')
  const all = text
  const quotes = (Array.isArray(out.quotes) ? out.quotes : []).filter((q: { text?: string }) => typeof q?.text === 'string' && quoteInSource(q.text, all)).slice(0, 8)
  const numbers = (Array.isArray(out.numbers) ? out.numbers : []).filter((n: { value?: string }) => typeof n?.value === 'string' && normalise(all).includes(normalise(n.value).replace(/\s*(cr|crore|bn|billion|lakh)$/, ''))).slice(0, 12)
  const ids = new Set(stories.map((s) => s.id))
  const quiz = (Array.isArray(out.quiz) ? out.quiz : []).filter((q: { ref?: string }) => typeof q?.ref === 'string' && ids.has(q.ref)).slice(0, 10)
  return { ...out, quotes, numbers, quiz }
}

// ─── Storing and sending the finished PDF ────────────────────────────────────

export async function magazineUploadToken(pathname: string): Promise<string | null> {
  const token = process.env.BLOB_READ_WRITE_TOKEN
  const cover = isMagazineCoverPath(pathname)
  if (!token || !(cover || isMagazinePath(pathname))) return null
  return generateClientTokenFromReadWriteToken({
    token, pathname, allowedContentTypes: [cover ? 'image/jpeg' : 'application/pdf'], maximumSizeInBytes: (cover ? 2 : 200) * 1024 * 1024,
    validUntil: Date.now() + 60 * 60 * 1000, addRandomSuffix: true, allowOverwrite: false,
  })
}

export async function listIssues(): Promise<MagazineIssue[]> {
  return parseIssues(await getSetting(MAGAZINE_ISSUES_KEY).catch(() => null))
}

/** Who gets the magazine mail (and the Admin test mail): MAGAZINE_EMAIL, else the site's owner account(s). Never typed in. */
export async function magazineRecipients(): Promise<string[]> {
  const to = (process.env.MAGAZINE_EMAIL || '').split(',').map((s) => s.trim()).filter(Boolean)
  if (!to.length) {
    const owners = await db.select({ email: users.email }).from(users).where(eq(users.role, 'owner')).limit(3)
    to.push(...owners.map((o) => o.email).filter(Boolean))
  }
  return to
}

/** Records the issue for the admin page and mails the download link to the site's owner account(s). */
export async function publishIssue(issue: MagazineIssue): Promise<{ saved: true; mailed: number }> {
  await setSetting(MAGAZINE_ISSUES_KEY, JSON.stringify(addIssue(await listIssues(), issue)))
  const to = await magazineRecipients()
  let mailed = 0
  if (to.length && process.env.SMTP_HOST) {
    const t = nodemailer.createTransport({ host: process.env.SMTP_HOST, port: Number(process.env.SMTP_PORT) || 587, secure: process.env.SMTP_SECURE === 'true', auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASSWORD } })
    const site = process.env.NEXT_PUBLIC_SITE_URL || 'https://newsedition.in'
    try {
      await t.sendMail({
        from: process.env.EMAIL_FROM, to,
        subject: `News Edition Magazine, ${issue.label}, is ready to print`,
        text: `The ${issue.label} issue of the News Edition Monthly E-Magazine is ready: ${issue.pages} pages, A4 with 3 mm bleed, ${(issue.bytes / 1e6).toFixed(1)} MB.\n\nDownload the PDF: ${issue.url}\n\nAll issues: ${site}/admin/magazine`,
      })
      mailed = to.length
    } catch (error) {
      console.error('Magazine mail failed:', error)
    }
  }
  return { saved: true, mailed }
}
