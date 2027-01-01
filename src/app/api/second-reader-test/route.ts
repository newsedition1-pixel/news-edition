import { NextRequest, NextResponse } from 'next/server'
import { like } from 'drizzle-orm'
import { db } from '@/lib/db'
import { settings } from '@/lib/db/schema'
import { getSetting } from '@/lib/settings'
import { discoverStories, fetchText } from '@/lib/news/feeds'
import { extractArticle } from '@/lib/news/articleText'
import { parseAlertRecord } from '@/lib/social/xalert'
import { parseQuoteLog } from '@/lib/quotes/quotes'
import { askSecondReader } from '@/lib/ai/secondReader'
import type { ReaderInput } from '@/lib/social/secondReader'

export const dynamic = 'force-dynamic'
export const maxDuration = 300

/**
 * Test only, never merged: the second reader (PR 232) reads posts that are already out. It posts nothing and writes nothing.
 * ?job=alerts|quotes&since=<ISO> shows the cases (free). &go=approved asks the model, at most 40 calls a request.
 * ?job=one&c=<ReaderInput JSON>[&link=<report page>]&go=approved asks about one case. `p` (JSON) patches: {id: {line, hindi, role, reports}}.
 */
const strip = (t: string | undefined) => (t ?? '').split('\n\n')[0].replace(/^(BREAKING|\u092c\u094d\u0930\u0947\u0915\u093f\u0902\u0917):\s*/, '').trim()
const norm = (t: string) => t.toLowerCase().replace(/[^a-z0-9\u0900-\u097f]+/g, ' ').trim()

export async function GET(request: NextRequest) {
  if (process.env.VERCEL_ENV !== 'preview') return new NextResponse(null, { status: 404 })
  const q = request.nextUrl.searchParams
  const job = q.get('job') ?? 'alerts'
  const since = Date.parse(q.get('since') ?? '') || Date.now() - 86_400_000
  const patch = JSON.parse(q.get('p') ?? '{}') as Record<string, { line?: string; hindi?: string | null; role?: string; quote?: string; reports?: { title: string; summary: string }[] }>
  const only = q.get('only')?.split(',')
  const cases: { id: string; at: string; note?: string; input: ReaderInput }[] = []

  const pageText = async (link: string) => {
    const page = await fetchText(link, 12000)
    return page ? extractArticle(page.text, page.finalUrl).text : ''
  }

  if (job === 'alerts') {
    const rows = await db.select({ key: settings.key, value: settings.value }).from(settings).where(like(settings.key, 'xAlert:%'))
    const items = (await discoverStories('')).stories.flatMap((s) => s.items)
    for (const r of rows) {
      const rec = parseAlertRecord(r.value)
      if (!rec || rec.dry || rec.status !== 'sent' || Date.parse(rec.at) < since) continue
      const id = rec.tweetId ?? r.key
      const reports = rec.titles.map((t) => ({ title: t, summary: items.find((i) => norm(i.title) === norm(t))?.summary ?? '' }))
      const p = patch[id] ?? {}
      const hi = rec.lang === 'hi'
      cases.push({
        id, at: rec.at, note: `${rec.lang ?? 'en'} ${rec.source ?? ''} ${rec.postId ?? ''}`,
        input: { kind: 'alert', line: p.line ?? strip(rec.text), hindi: p.hindi !== undefined ? p.hindi : hi ? strip(rec.text) : rec.facebookText ? strip(rec.facebookText) : null, reports: p.reports ?? reports },
      })
    }
  } else if (job === 'quotes') {
    for (const e of parseQuoteLog(await getSetting('quoteCardLog'))) {
      if (Date.parse(e.at) < since) continue
      const p = patch[e.id] ?? {}
      cases.push({ id: e.id, at: e.at, note: `${e.link} ${Object.entries(e.results ?? {}).filter(([, v]) => v.ok).map(([k]) => k).join(',')}`, input: { kind: 'quote', quote: p.quote ?? e.quote, name: e.speaker, role: p.role ?? '?', report: await pageText(e.link) } })
    }
  } else {
    const input = JSON.parse(q.get('c') ?? '{}') as ReaderInput
    if (input.kind === 'quote' && q.get('link')) input.report = await pageText(q.get('link')!)
    cases.push({ id: 'one', at: '', input })
  }
  cases.sort((a, b) => a.at.localeCompare(b.at))
  const list = only ? cases.filter((c) => only.includes(c.id)) : cases
  if (q.get('go') !== 'approved') return NextResponse.json({ free: true, n: list.length, list })

  const usage = { in: 0, out: 0, calls: 0 }
  const real = globalThis.fetch
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const res = await real(input, init)
    if (String(input instanceof Request ? input.url : input).includes('api.openai.com/v1/chat')) {
      const d = await res.clone().json().catch(() => null)
      usage.calls++
      usage.in += d?.usage?.prompt_tokens ?? 0
      usage.out += d?.usage?.completion_tokens ?? 0
    }
    return res
  }) as typeof fetch
  const out: unknown[] = []
  try {
    for (const c of list.slice(0, 40)) {
      const t = Date.now()
      const verdict = await askSecondReader(c.input)
      out.push({ id: c.id, text: c.input.kind === 'alert' ? c.input.line : c.input.quote, verdict, ms: Date.now() - t })
    }
  } finally {
    globalThis.fetch = real
  }
  return NextResponse.json({ usage, usd: (usage.in * 0.1 + usage.out * 0.5) / 1e6, out })
}
