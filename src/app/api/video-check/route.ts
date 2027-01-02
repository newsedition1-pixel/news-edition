import { NextRequest, NextResponse } from 'next/server'
import { authoriseAnyCron } from '@/lib/news/cronGate'
import { getSetting, setSetting } from '@/lib/settings'
import { listen, readParts, reviewVideo, type Sheet } from '@/lib/video/quality'
import { addQualityEntry, parseQualityLog, QUALITY_LOG_KEY, readHeard, readMeasured, readMeta, VIDEO_PUBLISH_KEY } from '@/lib/video/qualityPure'
import { desksFor, type DeskVerdict } from '@/lib/video/desks'
import { giveCarry, givePass, readCarry } from '@/lib/video/pass'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 300

/** Every workflow that publishes a video. */
const WORKFLOWS = ['reel-post.yml', 'ians-auto.yml', 'newsroom.yml', 'reel-youtube.yml', 'quote-cards.yml', 'x-video.yml'] as const
const NO_STORE = { headers: { 'Cache-Control': 'no-store' } }

/** 1 to 8 contact sheets: base64 JPEG with the times of their frames. */
function readSheets(raw: unknown): Sheet[] | null {
  if (!Array.isArray(raw) || raw.length < 1 || raw.length > 8) return null
  const out: Sheet[] = []
  for (const s of raw) {
    const o = s as { times?: unknown; jpg?: unknown }
    if (typeof o?.jpg !== 'string' || !o.jpg.startsWith('/9j/') || o.jpg.length > 1_200_000 || !/^[A-Za-z0-9+/=]+$/.test(o.jpg)) return null
    out.push({ jpg: o.jpg, times: (Array.isArray(o.times) ? o.times : []).filter((t): t is number => typeof t === 'number').slice(0, 4) })
  }
  return out
}

/**
 * The quality gate (owner 1 Jan 2027), called by newsroom/pipeline/quality.mjs with the finished file's facts:
 *   { stage: 'listen', title, parts }                     → { segments }: the words, with times
 *   { stage: 'review', meta, measured, segments, sheets } → { pass, repair, reasons, fixes, scores, token?, carry? }
 * repair: everything that stops it can be mended in this file with `fixes`; the caller sends it again with `carry` in its meta and only
 * the desks concerned look again (`again`: how many). asked: how many desks were paid for.
 * A pass comes with a signed token; the publish routes post no video without one. Every verdict is logged for Admin > IANS Video.
 * Anything that goes wrong here is a fail: nothing is published unchecked.
 */
export async function POST(request: NextRequest) {
  const auth = await authoriseAnyCron(request.headers, [...WORKFLOWS])
  if (!auth.ok) return NextResponse.json({ error: 'Unauthorised', reason: auth.reason }, { status: 401 })
  let body: Record<string, unknown>
  try {
    body = (await request.json()) as Record<string, unknown>
  } catch {
    return NextResponse.json({ error: 'Send JSON.' }, { status: 400 })
  }
  if (body.stage === 'listen') {
    const parts = readParts(body.parts)
    if (!parts) return NextResponse.json({ error: 'parts missing or too large' }, { status: 400 })
    try {
      return NextResponse.json({ segments: parts.length ? await listen(parts, typeof body.title === 'string' ? body.title : '') : [] }, NO_STORE)
    } catch (e) {
      return NextResponse.json({ error: e instanceof Error ? e.message : 'speech-to-text failed' }, { status: 502 })
    }
  }
  const meta = readMeta(body.meta)
  const measured = readMeasured(body.measured)
  const sheets = readSheets(body.sheets)
  if (!meta || !measured || !sheets) return NextResponse.json({ error: 'meta, measured and sheets are required' }, { status: 400 })
  try {
    if ((await getSetting(VIDEO_PUBLISH_KEY)) === 'off') {
      return NextResponse.json({ pass: false, stopped: true, reasons: [{ code: 'stopped', what: 'video publishing is stopped in Admin > IANS Video' }], fixes: {} }, NO_STORE)
    }
    const r = await reviewVideo(meta, measured, readHeard(body.segments), sheets, {}, readCarry(meta.id, meta.carry) as DeskVerdict[])
    try {
      const log = parseQualityLog(await getSetting(QUALITY_LOG_KEY))
      await setSetting(QUALITY_LOG_KEY, JSON.stringify(addQualityEntry(log, { at: new Date().toISOString(), id: meta.id, kind: meta.kind, title: meta.title, attempt: meta.attempt, pass: r.pass, desks: r.desks, reasons: r.pass ? r.notes : r.reasons.map((x) => `${x.desk ?? 'check'}: ${x.what}`) })))
    } catch (e) {
      console.error('Video quality log not saved:', e)
    }
    console.log(`Video quality: ${r.pass ? 'pass' : 'fail'} ${meta.kind} "${meta.title.slice(0, 80)}" try ${meta.attempt}, tokens ${r.tokens.join('/')}${r.pass ? '' : `: ${r.reasons.map((x) => x.code).join(', ')}`}`)
    const token = r.pass ? givePass(meta.id) : null
    return NextResponse.json({ pass: r.pass && !!token, repair: r.repair, reasons: r.reasons, notes: r.notes, fixes: r.fixes, desks: r.desks, asked: r.asked, ...(r.repair ? { carry: giveCarry(meta.id, r.keep), again: desksFor(meta.kind).length - r.keep.length + 1 } : {}), ...(token ? { token } : {}) }, NO_STORE)
  } catch (error) {
    console.error('Video quality check error:', error)
    return NextResponse.json({ error: 'the check failed' }, { status: 500 })
  }
}
