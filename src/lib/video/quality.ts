import 'server-only'
import { buildReviewPrompt, buildReviewText, checkMeasured, checkWords, decide, parseReview, type Heard, type Measured, type Review, type VideoMeta } from './qualityPure'

/** The reviewer: the site's main model for every video that carries news footage or a script; a lighter one for statement cards. */
const MODEL = process.env.OPENAI_QUALITY_MODEL || 'gpt-6.1-terra'
const CARD_MODEL = process.env.OPENAI_QUALITY_CARD_MODEL || 'gpt-6-luna'
const EFFORT = process.env.OPENAI_QUALITY_EFFORT || 'medium'

export interface Sheet {
  times: number[]
  jpg: string
}

export interface SoundPart {
  start: number
  end: number
  mp3: Buffer
}

/** gpt-transcribe, $0.0045 a minute; whisper-1 and the gpt-4o transcribers are shut down on 26 Feb 2027. */
const LISTEN_MODEL = process.env.OPENAI_QUALITY_LISTEN_MODEL || 'gpt-transcribe'

async function hearPart(part: SoundPart, title: string, key: string): Promise<Heard> {
  let failure = ''
  for (let attempt = 0; attempt < 3; attempt++) {
    if (attempt) await new Promise((r) => setTimeout(r, 2000 * attempt))
    const form = new FormData()
    form.append('file', new Blob([new Uint8Array(part.mp3)], { type: 'audio/mpeg' }), 'part.mp3')
    form.append('model', LISTEN_MODEL)
    form.append('languages[]', 'hi')
    form.append('prompt', `Hindi news video. Headline: ${title.slice(0, 200)}. Write the speech in Devanagari.`)
    form.append('response_format', 'json')
    try {
      const res = await fetch('https://api.openai.com/v1/audio/transcriptions', { method: 'POST', headers: { Authorization: `Bearer ${key}` }, body: form, signal: AbortSignal.timeout(60_000) })
      if (res.ok) return { start: part.start, end: part.end, text: String(((await res.json()) as { text?: string }).text ?? '').replace(/\s+/g, ' ').trim() }
      failure = `speech-to-text answered ${res.status}`
      if (res.status !== 429 && res.status < 500) { failure += ` ${(await res.text()).slice(0, 160)}`; break }
    } catch (e) {
      failure = e instanceof Error && e.name === 'TimeoutError' ? 'speech-to-text took too long' : 'speech-to-text could not be reached'
    }
  }
  throw new Error(failure)
}

/** The words of the finished video, piece by piece with their times. Throws when a piece cannot be heard. */
export async function listen(parts: SoundPart[], title: string): Promise<Heard[]> {
  const key = process.env.OPENAI_API_KEY
  if (!key) throw new Error('OPENAI_API_KEY is not set')
  const out: Heard[] = []
  for (let i = 0; i < parts.length; i += 6) out.push(...(await Promise.all(parts.slice(i, i + 6).map((p) => hearPart(p, title, key)))))
  return out.filter((s) => s.text)
}

export interface ReviewOptions {
  model?: string
  effort?: string
}

async function askReviewer(meta: VideoMeta, m: Measured, heard: Heard[], sheets: Sheet[], opts: ReviewOptions): Promise<{ review: Review | null; failure: string; tokens: [number, number] }> {
  const key = process.env.OPENAI_API_KEY
  if (!key) return { review: null, failure: 'OPENAI_API_KEY is not set', tokens: [0, 0] }
  const model = opts.model || (meta.kind === 'card' ? CARD_MODEL : MODEL)
  let failure = ''
  for (let attempt = 0; attempt < 2; attempt++) {
    if (attempt) await new Promise((r) => setTimeout(r, 3000))
    try {
      const params = /^(o\d|gpt-[5-9])/.test(model) ? { max_completion_tokens: 8000, reasoning_effort: opts.effort || EFFORT } : { temperature: 0, max_tokens: 2000 }
      const res = await fetch('https://api.openai.com/v1/chat/completions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
        signal: AbortSignal.timeout(120_000),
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
        console.warn(`Video quality: ${model} answered ${res.status}: ${(await res.text()).slice(0, 300)}`)
        if (res.status !== 429 && res.status < 500) break
        continue
      }
      const data = (await res.json()) as { choices?: { message?: { content?: string } }[]; usage?: { prompt_tokens?: number; completion_tokens?: number } }
      const review = parseReview(data.choices?.[0]?.message?.content)
      if (review) return { review, failure: '', tokens: [data.usage?.prompt_tokens ?? 0, data.usage?.completion_tokens ?? 0] }
      failure = 'the reviewer gave no readable answer'
    } catch (e) {
      failure = e instanceof Error && e.name === 'TimeoutError' ? 'the reviewer took too long' : 'the reviewer could not be reached'
    }
  }
  return { review: null, failure, tokens: [0, 0] }
}

/** The verdict on one finished video. The reviewer looks even when a measured rule already failed, so a remake knows every fault. */
export async function reviewVideo(meta: VideoMeta, m: Measured, heard: Heard[], sheets: Sheet[], opts: ReviewOptions = {}) {
  const measured = checkMeasured(meta.kind, m)
  const said = checkWords(meta, m, heard)
  const { review, failure, tokens } = await askReviewer(meta, m, heard, sheets, opts)
  const d = decide(meta, measured, said, review)
  if (!review) d.reasons = d.reasons.map((r) => (r.code === 'check-failed' ? { ...r, what: failure || r.what } : r))
  return { ...d, scores: review?.scores ?? null, tokens }
}
