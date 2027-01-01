import 'server-only'
import { buildSameEventSystemPrompt, buildSameEventUserPrompt, parseSameEventJson, type RecentOwn, type SameEventAnswer, type StoryForCheck } from '@/lib/news/sameEvent'
import { isReasoningModel, textModel } from './textModels'

const MODEL = textModel('writer', process.env.OPENAI_SAME_EVENT_MODEL, process.env.OPENAI_AUDIT_MODEL, process.env.OPENAI_TEXT_MODEL)
const TIMEOUT_MS = 20_000

/**
 * Asks the model whether a new story is the same event as one of our recent articles (see lib/news/sameEvent.ts).
 * Returns null on any failure (no key, timeout, bad JSON): the story is then written as before, so a model problem
 * never stops the schedule.
 */
export async function judgeSameEvent(story: StoryForCheck, candidates: RecentOwn[], now: number): Promise<SameEventAnswer | null> {
  const key = process.env.OPENAI_API_KEY
  if (!key || candidates.length === 0) return null
  const params = isReasoningModel(MODEL) ? { max_completion_tokens: 2000, reasoning_effort: 'low' } : { temperature: 0, max_tokens: 150 }
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS)
  try {
    const res = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
      signal: controller.signal,
      body: JSON.stringify({
        model: MODEL,
        messages: [
          { role: 'system', content: buildSameEventSystemPrompt() },
          { role: 'user', content: buildSameEventUserPrompt(story, candidates, now) },
        ],
        response_format: { type: 'json_object' },
        ...params,
      }),
    })
    if (!res.ok) {
      console.error(`Same-event model failed (${res.status})`)
      return null
    }
    const data = await res.json()
    const raw = data.choices?.[0]?.message?.content
    if (!raw || data.choices?.[0]?.finish_reason === 'length') return null
    return parseSameEventJson(raw, candidates.length)
  } catch (err) {
    console.error('Same-event model error:', err instanceof Error ? err.message : err)
    return null
  } finally {
    clearTimeout(timer)
  }
}
