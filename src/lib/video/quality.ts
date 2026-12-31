import 'server-only'
import { isReasoningModel } from '@/lib/ai/openai'
import { buildReviewPrompt, buildReviewText, checkMeasured, checkWords, decide, heardSegments, parseReview, type Heard, type Measured, type Review, type VideoMeta } from './qualityPure'

/** The reviewer: the site's main model for every video that carries news footage or a script; a lighter one for statement cards. */
const MODEL = process.env.OPENAI_QUALITY_MODEL || process.env.OPENAI_TEXT_MODEL || 'gpt-4.1'
const CARD_MODEL = process.env.OPENAI_QUALITY_CARD_MODEL || 'gpt-4.1-mini'

export interface Sheet {
  times: number[]
  jpg: string
}

/** The words of the finished video with their times (whisper-1, about $0.006 a minute). Throws when it cannot be heard. */
export async function listen(audio: Buffer): Promise<Heard[]> {
  const key = process.env.OPENAI_API_KEY
  if (!key) throw new Error('OPENAI_API_KEY is not set')
  let failure = ''
  for (let attempt = 0; attempt < 2; attempt++) {
    if (attempt) await new Promise((r) => setTimeout(r, 3000))
    const form = new FormData()
    form.append('file', new Blob([new Uint8Array(audio)], { type: 'audio/mpeg' }), 'video.mp3')
    form.append('model', 'whisper-1')
    form.append('language', 'hi')
    form.append('response_format', 'verbose_json')
    form.append('timestamp_granularities[]', 'segment')
    try {
      const res = await fetch('https://api.openai.com/v1/audio/transcriptions', { method: 'POST', headers: { Authorization: `Bearer ${key}` }, body: form, signal: AbortSignal.timeout(120_000) })
      if (res.ok) return heardSegments(await res.json())
      failure = `speech-to-text answered ${res.status}`
      if (res.status !== 429 && res.status < 500) break
    } catch (e) {
      failure = e instanceof Error && e.name === 'TimeoutError' ? 'speech-to-text took too long' : 'speech-to-text could not be reached'
    }
  }
  throw new Error(failure)
}

async function askReviewer(meta: VideoMeta, m: Measured, heard: Heard[], sheets: Sheet[]): Promise<{ review: Review | null; failure: string; tokens: number }> {
  const key = process.env.OPENAI_API_KEY
  if (!key) return { review: null, failure: 'OPENAI_API_KEY is not set', tokens: 0 }
  const model = meta.kind === 'card' ? CARD_MODEL : MODEL
  let failure = ''
  for (let attempt = 0; attempt < 2; attempt++) {
    if (attempt) await new Promise((r) => setTimeout(r, 3000))
    try {
      const params = isReasoningModel(model) ? { max_completion_tokens: 6000, reasoning_effort: 'medium' } : { temperature: 0, max_tokens: 1500 }
      const res = await fetch('https://api.openai.com/v1/chat/completions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
        signal: AbortSignal.timeout(90_000),
        body: JSON.stringify({
          model,
          messages: [
            { role: 'system', content: buildReviewPrompt(meta) },
            {
              role: 'user',
              content: [
                { type: 'text', text: buildReviewText(meta, m, heard, sheets.map((s) => s.times)) },
                ...sheets.map((s) => ({ type: 'image_url', image_url: { url: `data:image/jpeg;base64,${s.jpg}`, detail: 'high' } })),
              ],
            },
          ],
          response_format: { type: 'json_object' },
          ...params,
        }),
      })
      if (!res.ok) {
        failure = `the reviewer answered ${res.status}`
        if (res.status !== 429 && res.status < 500) break
        continue
      }
      const data = (await res.json()) as { choices?: { message?: { content?: string } }[]; usage?: { total_tokens?: number } }
      const review = parseReview(data.choices?.[0]?.message?.content)
      if (review) return { review, failure: '', tokens: data.usage?.total_tokens ?? 0 }
      failure = 'the reviewer gave no readable answer'
    } catch (e) {
      failure = e instanceof Error && e.name === 'TimeoutError' ? 'the reviewer took too long' : 'the reviewer could not be reached'
    }
  }
  return { review: null, failure, tokens: 0 }
}

/** The verdict on one finished video. The reviewer looks even when a measured rule already failed, so a remake knows every fault. */
export async function reviewVideo(meta: VideoMeta, m: Measured, heard: Heard[], sheets: Sheet[]) {
  const measured = checkMeasured(meta.kind, m)
  const said = checkWords(meta, m, heard)
  const { review, failure, tokens } = await askReviewer(meta, m, heard, sheets)
  const d = decide(meta, measured, said, review)
  if (!review) d.reasons = d.reasons.map((r) => (r.code === 'check-failed' ? { ...r, what: failure || r.what } : r))
  return { ...d, scores: review?.scores ?? null, tokens }
}
