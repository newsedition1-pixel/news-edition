import { NextRequest, NextResponse } from 'next/server'
import { authoriseCron } from '@/lib/news/cronGate'
import { generateCoverImage } from '@/lib/ai/openai'
import { illustrationPrompt } from '@/lib/newsroom/illustrate'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 300

/**
 * One AI illustration for a part of a newsroom video (Amit chose AI pictures on 21 Dec 2026), drawn with the
 * site's OpenAI account. Called only by the `newsroom.yml` workflow (GitHub OIDC).
 * POST { scene, context } answers { image: "data:image/jpeg;base64,..." }. The picture is always labelled
 * "AI illustration" in the video; the prompt keeps real people, text and logos out of it.
 */
export async function POST(request: NextRequest) {
  const auth = await authoriseCron(request.headers, 'newsroom.yml')
  if (!auth.ok) return NextResponse.json({ error: 'Unauthorised', reason: auth.reason }, { status: 401 })
  const body = (await request.json().catch(() => ({}))) as { scene?: unknown; context?: unknown }
  const prompt = illustrationPrompt(String(body.scene ?? ''), String(body.context ?? ''))
  if (!prompt) return NextResponse.json({ error: 'scene is required' }, { status: 400 })
  try {
    return NextResponse.json({ image: await generateCoverImage(prompt, { quality: 'high', jpeg: true, maxChars: 2500 }) })
  } catch (error) {
    console.error('Newsroom illustration error:', error)
    return NextResponse.json({ error: error instanceof Error ? error.message.slice(0, 300) : 'Server error' }, { status: 502 })
  }
}
