import { NextRequest, NextResponse } from 'next/server'
import { and, eq } from 'drizzle-orm'
import { db } from '@/lib/db'
import { articles, settings } from '@/lib/db/schema'
import { bearerToken } from '@/lib/news/cronAuth'
import { getSetting, setSetting } from '@/lib/settings'
import { HAS_HINDI, hindiTitlePrompt, MIN_REEL_KEY_LENGTH, mayStart, parseHindiTitle, parseReelRequest, parseState, reelDescription, reelKey, type ReelYtState } from '@/lib/reel/youtubeQueue'
import { askJson } from '@/lib/social/xwriter'
import { createHash, timingSafeEqual } from 'node:crypto'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const WORKFLOWS = 'https://api.github.com/repos/newsedition1-pixel/news-edition/actions/workflows'
const NO_STORE = { 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' }

function keyMatches(given: string): boolean {
  const secret = process.env.REEL_YOUTUBE_KEY ?? ''
  if (!given || secret.length < MIN_REEL_KEY_LENGTH) return false
  const a = createHash('sha256').update(given).digest()
  const b = createHash('sha256').update(secret).digest()
  return timingSafeEqual(a, b)
}

/**
 * The YouTube part of a daily Reel (owner 24 Dec 2026, "Wahi Reel bhejo"): the Reel task calls
 * GET /api/reel-youtube?key=...&slug=...&file=<Drive file id>&title=...&at=<slot, ISO with zone>
 * (a GET, because the task can only fetch Vercel pages). The key is REEL_YOUTUBE_KEY (Bearer header also accepted).
 * The site checks the article is published, keeps one record per story (a second call for the same story is a duplicate)
 * and starts reel-youtube.yml, which downloads the MP4 from Drive and uploads it to the channel, scheduled for the slot.
 * With social=1 and caption=... (owner 26 Dec 2026, no Metricool) it starts reel-post.yml instead, which also posts the same
 * MP4 as an Instagram Reel and a Facebook Reel at the slot; the Reel then goes to Instagram and Facebook even when YouTube
 * gets no checked Hindi title.
 */
export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams
  const given = params.get('key') || bearerToken(request.headers.get('authorization'))
  if (!keyMatches(given)) return NextResponse.json({ error: 'Unauthorised' }, { status: 401, headers: NO_STORE })
  const parsed = parseReelRequest(params)
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400, headers: NO_STORE })
  const req = parsed.value

  const token = process.env.NEWSROOM_GITHUB_TOKEN
  if (!token) return NextResponse.json({ error: 'NEWSROOM_GITHUB_TOKEN is not set' }, { status: 503, headers: NO_STORE })

  const [article] = await db
    .select({ title: articles.title })
    .from(articles)
    .where(and(eq(articles.slug, req.slug), eq(articles.status, 'published')))
    .limit(1)
  if (!article) return NextResponse.json({ error: 'No published article with this slug' }, { status: 404, headers: NO_STORE })

  const key = reelKey(req.slug)
  const existing = parseState(await getSetting(key))
  if (!mayStart(existing)) return NextResponse.json({ duplicate: true, state: existing?.state, videoId: existing?.videoId ?? null }, { headers: NO_STORE })

  const rec: ReelYtState = { state: 'started', file: req.file, at: new Date().toISOString() }
  if (existing) {
    await setSetting(key, JSON.stringify(rec))
  } else {
    const rows = await db.insert(settings).values({ key, value: JSON.stringify(rec), updatedAt: new Date() }).onConflictDoNothing().returning({ key: settings.key })
    // Two calls at once for the same story: only the first starts a run.
    if (rows.length === 0) return NextResponse.json({ duplicate: true, state: 'started' }, { headers: NO_STORE })
  }

  // YouTube is Hindi only (owner 23 Dec 2026; yt-tuner plan 24 Dec): an English headline gets a checked Hindi title, or no upload.
  let headline = req.title?.replace(/\s*\|\s*NewsEdition\s*$/i, '') || article.title
  let youtube = true
  if (!HAS_HINDI.test(headline)) {
    const p = hindiTitlePrompt(headline)
    const hindi = parseHindiTitle(await askJson([{ role: 'system', content: p.system }, { role: 'user', content: p.user }], 120), headline)
    if (!hindi) {
      if (!req.social) {
        await setSetting(key, JSON.stringify({ ...rec, state: 'skipped', note: 'YouTube is Hindi only and no checked Hindi title was written' }))
        return NextResponse.json({ skipped: 'YouTube is Hindi only; no checked Hindi title' }, { headers: NO_STORE })
      }
      youtube = false
    } else headline = hindi
  }
  const title = `${headline} | NewsEdition`.slice(0, 100)
  const workflow = req.social ? 'reel-post.yml' : 'reel-youtube.yml'
  const inputs: Record<string, string> = { slug: req.slug, file: req.file, title, description: reelDescription(article.title, req.slug), publish_at: req.publishAt }
  if (req.social) Object.assign(inputs, { caption: req.caption, youtube: youtube ? 'true' : 'false' })
  try {
    const res = await fetch(`${WORKFLOWS}/${workflow}/dispatches`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', 'Content-Type': 'application/json' },
      body: JSON.stringify({ ref: 'master', inputs }),
      signal: AbortSignal.timeout(15000),
    })
    if (!res.ok) {
      const body = (await res.text()).slice(0, 300)
      console.error('Reel dispatch failed:', workflow, res.status, body)
      await setSetting(key, JSON.stringify({ ...rec, state: 'failed', note: `GitHub refused the run (${res.status})` }))
      return NextResponse.json({ error: 'GitHub refused the run', status: res.status }, { status: 502, headers: NO_STORE })
    }
  } catch (error) {
    console.error('Reel dispatch error:', error)
    await setSetting(key, JSON.stringify({ ...rec, state: 'failed', note: 'Could not reach GitHub' }))
    return NextResponse.json({ error: 'Could not reach GitHub' }, { status: 502, headers: NO_STORE })
  }
  return NextResponse.json({ started: true, slug: req.slug, publishAt: req.publishAt || 'now', ...(req.social ? { social: true, youtube } : {}) }, { status: 202, headers: NO_STORE })
}
