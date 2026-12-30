/**
 * The narrator of the daily X video, on OpenAI's Realtime API.
 *
 * OpenAI shuts down its speech models (gpt-4o-mini-tts, tts-1, tts-1-hd) on 6 Jan 2027 and names gpt-realtime-2.1-mini
 * as the replacement. That model is reachable only through the Realtime API (a WebSocket), not through /v1/audio/speech,
 * so the text goes in as a user message and the spoken answer comes back as 24 kHz PCM, which is wrapped into a WAV here.
 * A realtime model is a conversational model: it is told to read the text word for word, and its own transcript of what it
 * said is compared with the text, so a voice that adds, drops or answers something is never used.
 *
 * The pure helpers (model and voice choice, the WAV header, the transcript check) are unit-tested; the WebSocket call is
 * kept small and never throws.
 */

/** The replacement OpenAI names for its retired speech models. */
export const REALTIME_TTS_DEFAULT = 'gpt-realtime-2.1-mini'
/** The male voice closest to the old `onyx`, which realtime models do not have (OpenAI recommends marin and cedar). */
export const REALTIME_VOICE_DEFAULT = 'cedar'
export const REALTIME_VOICES = ['alloy', 'ash', 'ballad', 'coral', 'echo', 'sage', 'shimmer', 'verse', 'marin', 'cedar'] as const

/** Speech models OpenAI shuts down on 6 Jan 2027: a setting that still names one gets the replacement instead. */
const RETIRED = /^(tts-1(-hd)?|gpt-4o-mini-tts)(-\d{4}-\d{2}-\d{2})?$/i

/** The model to use for a setting (OPENAI_TTS_MODEL): empty or retired gives the realtime replacement. */
export function ttsModel(setting: string | undefined): string {
  const name = (setting ?? '').trim()
  if (!name || RETIRED.test(name)) return REALTIME_TTS_DEFAULT
  return name
}

export function isRealtimeModel(model: string): boolean {
  return /realtime/i.test(model)
}

/** The voice for a realtime model: a voice it does not have (such as the old default `onyx`) gives cedar. */
export function realtimeVoice(setting: string | undefined): string {
  const name = (setting ?? '').trim().toLowerCase()
  return (REALTIME_VOICES as readonly string[]).includes(name) ? name : REALTIME_VOICE_DEFAULT
}

/** 16-bit mono PCM wrapped as a WAV file (ffmpeg and ffprobe read it whatever the file is called). */
export function pcmToWav(pcm: Uint8Array, sampleRate = 24_000): Uint8Array {
  const out = new Uint8Array(44 + pcm.byteLength)
  const view = new DataView(out.buffer)
  const text = (at: number, s: string) => {
    for (let i = 0; i < s.length; i++) out[at + i] = s.charCodeAt(i)
  }
  text(0, 'RIFF')
  view.setUint32(4, 36 + pcm.byteLength, true)
  text(8, 'WAVE')
  text(12, 'fmt ')
  view.setUint32(16, 16, true) // fmt chunk size
  view.setUint16(20, 1, true) // PCM
  view.setUint16(22, 1, true) // mono
  view.setUint32(24, sampleRate, true)
  view.setUint32(28, sampleRate * 2, true) // bytes per second
  view.setUint16(32, 2, true) // block align
  view.setUint16(34, 16, true) // bits per sample
  text(36, 'data')
  view.setUint32(40, pcm.byteLength, true)
  out.set(pcm, 44)
  return out
}

/** Words of a text for comparison: punctuation (Latin and the Hindi danda) dropped, lower case. */
export function spokenWords(text: string): string[] {
  return text
    .normalize('NFC')
    .toLowerCase()
    .replace(/[\u0964\u0965.,!?;:"'“”‘’()[\]{}…—–\-/]/g, ' ')
    .split(/\s+/)
    .filter(Boolean)
}

/** How closely what was said follows the text: 1 is word for word (2 x longest common word run / total words). */
export function readingMatch(text: string, transcript: string): number {
  const a = spokenWords(text)
  const b = spokenWords(transcript)
  if (a.length === 0 || b.length === 0) return 0
  let prev = new Array<number>(b.length + 1).fill(0)
  for (let i = 1; i <= a.length; i++) {
    const row = new Array<number>(b.length + 1).fill(0)
    for (let j = 1; j <= b.length; j++) row[j] = a[i - 1] === b[j - 1] ? prev[j - 1] + 1 : Math.max(prev[j], row[j - 1])
    prev = row
  }
  return (2 * prev[b.length]) / (a.length + b.length)
}

/** Below this the voice said something other than the text (an answer, a skipped sentence): it is not used. */
export const MIN_READING_MATCH = 0.8

/** The fixed part of the narrator's instructions: read, never talk. The style (tone, language) follows it. */
export const READER_RULES =
  'You are a voice that reads text aloud for a news video. You are not an assistant and you never talk to the user. ' +
  'When you receive text, read all of it aloud exactly as written, word for word, from the first word to the last. ' +
  'Do not greet, introduce, explain, answer, comment, translate, summarise, add or leave out anything. ' +
  'Read numbers, names and acronyms as a newsreader would. Say nothing after the last word.'

export interface RealtimeSpeech {
  pcm: Uint8Array
  transcript: string
}

/** The answer of one realtime session: the spoken PCM and the model's transcript, or null on any failure. Never throws. */
export async function realtimeSpeak(
  opts: { key: string; model: string; voice: string; text: string; style: string; timeoutMs?: number; url?: string },
): Promise<RealtimeSpeech | null> {
  const { key, model, voice, text, style, timeoutMs = 60_000, url = 'wss://api.openai.com/v1/realtime' } = opts
  return new Promise((resolve) => {
    let ws: WebSocket
    const chunks: Uint8Array[] = []
    let transcript = ''
    let settled = false
    const finish = (result: RealtimeSpeech | null, why?: string) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      if (why) console.warn('X video voice:', why)
      try {
        ws?.close()
      } catch {
        /* already closed */
      }
      resolve(result)
    }
    const timer = setTimeout(() => finish(null, 'realtime session timed out'), timeoutMs)
    try {
      // Node's WebSocket (undici) takes request headers in its second argument; the API key goes in Authorization.
      const init = { headers: { Authorization: `Bearer ${key}` } } as unknown as string[]
      ws = new WebSocket(`${url}?model=${encodeURIComponent(model)}`, init)
    } catch (err) {
      finish(null, `realtime connection error: ${err instanceof Error ? err.message : err}`)
      return
    }
    const send = (event: object) => ws.send(JSON.stringify(event))
    ws.addEventListener('open', () => {
      send({
        type: 'session.update',
        session: {
          type: 'realtime',
          output_modalities: ['audio'],
          instructions: `${READER_RULES} ${style}`,
          audio: { output: { format: { type: 'audio/pcm', rate: 24_000 }, voice } },
        },
      })
      send({ type: 'conversation.item.create', item: { type: 'message', role: 'user', content: [{ type: 'input_text', text }] } })
      send({ type: 'response.create', response: { output_modalities: ['audio'] } })
    })
    ws.addEventListener('message', (msg: MessageEvent) => {
      let event: { type?: string; delta?: string; error?: { message?: string }; response?: { status?: string; status_details?: unknown } }
      try {
        event = JSON.parse(typeof msg.data === 'string' ? msg.data : Buffer.from(msg.data as ArrayBuffer).toString('utf8'))
      } catch {
        return
      }
      switch (event.type) {
        case 'response.output_audio.delta':
          if (event.delta) chunks.push(Buffer.from(event.delta, 'base64'))
          break
        case 'response.output_audio_transcript.delta':
          if (event.delta) transcript += event.delta
          break
        case 'error':
          finish(null, `realtime error: ${event.error?.message ?? 'unknown'}`)
          break
        case 'response.done': {
          const status = event.response?.status
          if (status && status !== 'completed') {
            finish(null, `realtime response ${status} ${JSON.stringify(event.response?.status_details ?? '').slice(0, 200)}`)
            break
          }
          finish({ pcm: Buffer.concat(chunks), transcript })
          break
        }
      }
    })
    ws.addEventListener('error', () => finish(null, 'realtime socket error'))
    ws.addEventListener('close', (e: CloseEvent) => finish(null, `realtime socket closed early (${e.code} ${e.reason || ''})`.trim()))
  })
}
