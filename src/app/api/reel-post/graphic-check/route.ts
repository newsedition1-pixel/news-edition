import { NextRequest, NextResponse } from 'next/server'
import { authoriseAnyCron } from '@/lib/news/cronGate'
import { getSetting, setSetting } from '@/lib/settings'
import { isReasoningModel } from '@/lib/ai/openai'
import {
  GRAPHIC_LOG_KEY,
  addGraphicEntry,
  buildGraphicSystemPrompt,
  buildGraphicUserText,
  graphicHints,
  keepOffYoutube,
  parseGraphicLog,
  parseGraphicVerdict,
  readFrames,
  type GraphicVerdict,
} from '@/lib/reel/graphicPure'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 90

const MODEL = process.env.OPENAI_GRAPHIC_MODEL || process.env.OPENAI_LOGO_MODEL || process.env.OPENAI_TEXT_MODEL || 'gpt-4o-mini'

/**
 * POST from every workflow that uploads to YouTube (reel-post.yml: IANS Reels and daily Reels; ians-auto.yml: IANS news packages;
 * newsroom.yml: 3D packages; reel-youtube.yml: daily Reels' YouTube part): { title, text, source, frames: [base64 JPEG, 1-8] } →
 * { youtube: true } or { youtube: false, reason }. Owner 31 Dec 2026, after a Community Guidelines warning for graphic content:
 * "Theek hai, filter lagao". Frames that show blood, injured people, dead bodies or clear physical violence, or that the model is
 * unsure about, keep the video off YouTube; every such skip is logged for Admin > IANS Video. When the check cannot run (no key,
 * model error), the answer is also "not on YouTube": a missed graphic video costs a strike, a skipped Short costs a few views.
 * Each frame goes at "low" detail: about $0.0004 a frame on gpt-4o-mini, so a check of 6-8 frames is well under ₹0.3.
 */
export async function POST(request: NextRequest) {
  const auth = await authoriseAnyCron(request.headers, ['reel-post.yml', 'ians-auto.yml', 'newsroom.yml', 'reel-youtube.yml'])
  if (!auth.ok) return NextResponse.json({ error: 'Unauthorised', reason: auth.reason }, { status: 401 })
  let title = ''
  let text = ''
  let source = ''
  let frames: string[] | null = null
  try {
    const body = (await request.json()) as { title?: unknown; text?: unknown; source?: unknown; frames?: unknown }
    title = typeof body.title === 'string' ? body.title.slice(0, 300) : ''
    text = typeof body.text === 'string' ? body.text.slice(0, 2000) : ''
    source = typeof body.source === 'string' ? body.source.replace(/[^a-z0-9-]/gi, '').slice(0, 30) : ''
    frames = readFrames(body.frames)
  } catch {
    frames = null
  }
  if (!frames) return NextResponse.json({ error: 'Send JSON with frames: 1-8 base64 JPEGs.' }, { status: 400 })

  const hints = graphicHints(`${title}\n${text}`)
  const skip = async (verdict: string, reason: string) => {
    try {
      const log = parseGraphicLog(await getSetting(GRAPHIC_LOG_KEY))
      await setSetting(GRAPHIC_LOG_KEY, JSON.stringify(addGraphicEntry(log, { at: new Date().toISOString(), source, title, verdict, reason })))
    } catch (e) {
      console.error('YouTube graphic log not saved:', e)
    }
    return NextResponse.json({ youtube: false, verdict, reason, hints }, { headers: { 'Cache-Control': 'no-store' } })
  }

  const key = process.env.OPENAI_API_KEY
  if (!key) return skip('check failed', 'OPENAI_API_KEY is not set')
  let verdict: GraphicVerdict | null = null
  let failure = ''
  for (let attempt = 0; attempt < 2 && !verdict; attempt++) {
    if (attempt) await new Promise((r) => setTimeout(r, 2000))
    try {
      const params = isReasoningModel(MODEL) ? { max_completion_tokens: 3000, reasoning_effort: 'low' } : { temperature: 0, max_tokens: 200 }
      const res = await fetch('https://api.openai.com/v1/chat/completions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
        signal: AbortSignal.timeout(40_000),
        body: JSON.stringify({
          model: MODEL,
          messages: [
            { role: 'system', content: buildGraphicSystemPrompt() },
            {
              role: 'user',
              content: [
                { type: 'text', text: buildGraphicUserText(title, hints, frames.length) },
                ...frames.map((f) => ({ type: 'image_url', image_url: { url: `data:image/jpeg;base64,${f}`, detail: 'low' } })),
              ],
            },
          ],
          response_format: { type: 'json_object' },
          ...params,
        }),
      })
      if (!res.ok) {
        failure = `OpenAI ${res.status}`
        if (res.status !== 429 && res.status < 500) break
        continue
      }
      const data = await res.json()
      verdict = parseGraphicVerdict(data.choices?.[0]?.message?.content)
      if (!verdict) failure = 'unreadable answer'
    } catch (e) {
      failure = e instanceof Error && e.name === 'TimeoutError' ? 'timeout' : 'network error'
    }
  }
  if (!verdict) return skip('check failed', failure || 'no answer')
  if (keepOffYoutube(verdict)) {
    const where = verdict.frames.length ? ` (frames ${verdict.frames.join(', ')} of ${frames.length})` : ''
    return skip(verdict.graphic ? 'graphic' : 'unsure', `${verdict.reason || 'no reason given'}${where}`)
  }
  return NextResponse.json({ youtube: true, hints }, { headers: { 'Cache-Control': 'no-store' } })
}
