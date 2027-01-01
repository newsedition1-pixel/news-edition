import 'server-only'
import { isReasoningModel, textModel } from '@/lib/ai/textModels'
import type { ArticleForSocial } from './compose'
import { writeDraft, type Message, type XDraft } from './xcopy'
import { MIN_READING_MATCH, isRealtimeModel, pcmToWav, readingMatch, realtimeSpeak, realtimeVoice, ttsModel } from './xvoice'

/** The model for tweets and replies. Short, checked text: a small model is enough and cheap. */
export const X_MODEL = textModel('writer', process.env.OPENAI_X_MODEL, process.env.OPENAI_TEXT_MODEL)

/** One JSON answer from the chat model, or null when there is no key, the call fails or it takes too long. Never throws. */
/** timeoutMs: how long to wait for the model (30 s by default; long scripts such as the newsroom's need more). */
export async function askJson(messages: Message[], maxTokens = 450, timeoutMs = 30_000): Promise<string | null> {
  const key = process.env.OPENAI_API_KEY
  if (!key) return null
  try {
    const params = isReasoningModel(X_MODEL)
      ? { max_completion_tokens: maxTokens + 3000, reasoning_effort: 'low' }
      : { temperature: 0.7, presence_penalty: 0.2, max_tokens: maxTokens }
    const res = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
      body: JSON.stringify({ model: X_MODEL, messages, response_format: { type: 'json_object' }, ...params }),
      signal: AbortSignal.timeout(timeoutMs),
    })
    if (!res.ok) return null
    const data = (await res.json()) as { choices?: { message?: { content?: string | null } }[] }
    return data.choices?.[0]?.message?.content ?? null
  } catch {
    return null
  }
}

/** The checked hook-and-fact copy (and poll, when asked) for one article; `draft` is null when nothing passed the checks. */
export async function writeXDraft(article: ArticleForSocial, wantPoll: boolean): Promise<{ draft: XDraft | null; issues: string[] }> {
  return writeDraft((messages) => askJson(messages), article, wantPoll)
}

/**
 * The narrator of the X video. Model and voice can be changed in Vercel (OPENAI_TTS_MODEL, OPENAI_TTS_VOICE).
 * Since 30 Dec 2026 the default is gpt-realtime-2.1-mini with the voice cedar: OpenAI shuts down gpt-4o-mini-tts, tts-1 and
 * tts-1-hd on 6 Jan 2027 (a setting that still names one of them gets the replacement), and realtime models have no `onyx`.
 */
export const TTS_MODEL = ttsModel(process.env.OPENAI_TTS_MODEL)
export const TTS_VOICE = isRealtimeModel(TTS_MODEL) ? realtimeVoice(process.env.OPENAI_TTS_VOICE) : process.env.OPENAI_TTS_VOICE || 'onyx'
const TTS_STYLE = 'A calm, clear Indian news presenter. Neutral, factual tone, moderate pace, short natural pauses between sentences.'
/** For the Hindi narration of the video: the text is Devanagari and must be read as Hindi, not as English with an accent. */
export const TTS_STYLE_HINDI = 'A calm, clear Hindi news presenter. Read the Devanagari text as natural spoken Hindi, in a neutral, factual tone, at a moderate pace, with short natural pauses at each full stop. Say English acronyms the way Indian newsreaders do.'

export interface Speech {
  audio: Uint8Array
  /** wav from a realtime model (24 kHz PCM), mp3 from /v1/audio/speech. */
  format: 'wav' | 'mp3'
}

/** The text read aloud, or null when there is no key, the call fails, it takes too long or the voice strayed from the text. Never throws. */
export async function speak(text: string, style: string = TTS_STYLE): Promise<Speech | null> {
  const key = process.env.OPENAI_API_KEY
  if (!key || !text.trim() || text.length > 1500) return null
  if (isRealtimeModel(TTS_MODEL)) return speakRealtime(key, text, style)
  try {
    const res = await fetch('https://api.openai.com/v1/audio/speech', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
      // `instructions` exists on the gpt-4o TTS models only; tts-1 would reject it.
      body: JSON.stringify({ model: TTS_MODEL, voice: TTS_VOICE, input: text, response_format: 'mp3', ...(/^gpt-4o/i.test(TTS_MODEL) ? { instructions: style } : {}) }),
      signal: AbortSignal.timeout(45_000),
    })
    if (!res.ok) {
      console.warn('X video voice: speech request failed', res.status)
      return null
    }
    const bytes = new Uint8Array(await res.arrayBuffer())
    return bytes.byteLength > 2000 ? { audio: bytes, format: 'mp3' } : null
  } catch (err) {
    console.warn('X video voice: speech request error', err instanceof Error ? err.message : err)
    return null
  }
}

/** Two tries at most: a reading that strays from the text (or a failed session) gets one more go, then the video has music only. */
async function speakRealtime(key: string, text: string, style: string): Promise<Speech | null> {
  for (let attempt = 1; attempt <= 2; attempt++) {
    const said = await realtimeSpeak({ key, model: TTS_MODEL, voice: TTS_VOICE, text, style })
    if (!said) continue
    if (said.pcm.byteLength < 48_000) {
      console.warn(`X video voice: realtime audio too short (${said.pcm.byteLength} bytes), try ${attempt}`)
      continue
    }
    const match = said.transcript.trim() ? readingMatch(text, said.transcript) : null
    if (match !== null && match < MIN_READING_MATCH) {
      console.warn(`X video voice: the reading strayed from the text (match ${match.toFixed(2)}), try ${attempt}: ${said.transcript.slice(0, 300)}`)
      continue
    }
    console.log(`X video voice: ${TTS_MODEL} ${TTS_VOICE}, ${(said.pcm.byteLength / 48_000).toFixed(1)} s, match ${match === null ? 'no transcript' : match.toFixed(2)}`)
    return { audio: pcmToWav(said.pcm), format: 'wav' }
  }
  return null
}
