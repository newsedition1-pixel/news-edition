import 'server-only'
import { isReasoningModel } from './openai'
import { matchSystemPrompt, matchUserPrompt, parseMatch, parseTranslation, translateSystemPrompt, translateUserPrompt } from '@/lib/ians/clipPrompt'
import type { ClipStatement } from '@/lib/ians/clipQueue'

/**
 * Model calls for the IANS clip articles (owner 31 Dec 2026; lib/ians/clipQueue.ts). OPENAI_CLIP_MODEL, default gpt-4.1-mini
 * (about ₹0.3 a clip for the translation, ₹0.05 for the match). Both return null on any failure: the clip simply waits for the
 * next run, and nothing else in the schedule stops.
 */
const MODEL = () => process.env.OPENAI_CLIP_MODEL || 'gpt-4.1-mini'

async function chat(system: string, user: string, maxTokens: number, timeoutMs: number): Promise<string | null> {
  const key = process.env.OPENAI_API_KEY
  if (!key) return null
  const model = MODEL()
  const params = isReasoningModel(model) ? { max_completion_tokens: maxTokens * 3, reasoning_effort: 'low' } : { temperature: 0.1, max_tokens: maxTokens }
  try {
    const res = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
      signal: AbortSignal.timeout(timeoutMs),
      body: JSON.stringify({ model, messages: [{ role: 'system', content: system }, { role: 'user', content: user }], response_format: { type: 'json_object' }, ...params }),
    })
    if (!res.ok) {
      console.error(`Clip model failed (${res.status})`)
      return null
    }
    const data = await res.json()
    if (data.choices?.[0]?.finish_reason === 'length') return null
    return data.choices?.[0]?.message?.content ?? null
  } catch (err) {
    console.error('Clip model error:', err instanceof Error ? err.message : err)
    return null
  }
}

export async function translateClip(clip: { title: string; text?: string; transcript?: string }): Promise<ClipStatement | null> {
  const raw = await chat(translateSystemPrompt(), translateUserPrompt(clip), 3000, 60_000)
  return raw ? parseTranslation(raw) : null
}

/** Which candidate report (0-based) covers the clip's statement or event, or null. */
export async function matchClipToReport(st: ClipStatement, candidates: { title: string; summary: string }[]): Promise<number | null> {
  if (candidates.length === 0) return null
  const raw = await chat(matchSystemPrompt(), matchUserPrompt(st, candidates), 120, 20_000)
  return raw ? parseMatch(raw, candidates.length) : null
}
