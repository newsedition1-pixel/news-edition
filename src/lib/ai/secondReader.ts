import 'server-only'
import { parseReader, readerPrompt, type ReaderInput, type ReaderVerdict } from '@/lib/social/secondReader'

const MODEL = process.env.OPENAI_SECOND_READER_MODEL || 'gpt-6-luna'

/** Null when the model gave no usable answer after two tries: the caller then posts nothing. */
export async function askSecondReader(input: ReaderInput): Promise<ReaderVerdict | null> {
  const key = process.env.OPENAI_API_KEY
  if (!key) return null
  const { system, user } = readerPrompt(input)
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await fetch('https://api.openai.com/v1/chat/completions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
        signal: AbortSignal.timeout(20_000),
        body: JSON.stringify({
          model: MODEL,
          messages: [{ role: 'system', content: system }, { role: 'user', content: user }],
          response_format: { type: 'json_object' },
          max_completion_tokens: 2500,
          reasoning_effort: 'low',
        }),
      })
      if (!res.ok) {
        console.warn(`Second reader: ${MODEL} answered ${res.status}: ${(await res.text()).slice(0, 200)}`)
        if (res.status !== 429 && res.status < 500) return null
        continue
      }
      const data = (await res.json()) as { choices?: { message?: { content?: string } }[] }
      const verdict = parseReader(input, data.choices?.[0]?.message?.content ?? null)
      if (verdict) return verdict
    } catch (e) {
      console.warn('Second reader not reached:', e instanceof Error ? e.message : e)
    }
  }
  return null
}
