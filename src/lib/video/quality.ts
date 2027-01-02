import 'server-only'
import { contextText, decide, deskPrompt, desksFor, holdsBack, keptDesks, readDesk, needsFrames, systemPrompt, type Desk, type DeskVerdict } from './desks'
import { checkMeasured, checkWords, isEcho, type Heard, type Measured, type VideoMeta } from './qualityPure'

/** The desks' model for every video that carries news footage or a script; a lighter one for statement cards. */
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

const MAX_AUDIO = 3_200_000 // all pieces together

/** The sound in pieces of a few seconds; [] = the file has no sound track (the measured rules say so). */
export function readParts(raw: unknown): SoundPart[] | null {
  if (!Array.isArray(raw) || raw.length > 80) return null
  let total = 0
  const out: SoundPart[] = []
  for (const p of raw) {
    const o = p as { start?: unknown; end?: unknown; mp3?: unknown }
    if (typeof o?.start !== 'number' || typeof o.end !== 'number' || typeof o.mp3 !== 'string') return null
    const mp3 = Buffer.from(o.mp3, 'base64')
    total += mp3.byteLength
    out.push({ start: o.start, end: o.end, mp3 })
  }
  return total <= MAX_AUDIO ? out : null
}

/** gpt-transcribe, $0.0045 a minute; whisper-1 and the gpt-4o transcribers are shut down on 26 Feb 2027. */
const LISTEN_MODEL = process.env.OPENAI_QUALITY_LISTEN_MODEL || 'gpt-transcribe'

async function hearPart(part: SoundPart, title: string, key: string): Promise<Heard> {
  let failure = ''
  let hint = title.replace(/#\S+/g, '').replace(/\s+/g, ' ').trim().slice(0, 200)
  for (let attempt = 0; attempt < 3; attempt++) {
    if (attempt) await new Promise((r) => setTimeout(r, 2000 * attempt))
    const form = new FormData()
    form.append('file', new Blob([new Uint8Array(part.mp3)], { type: 'audio/mpeg' }), 'part.mp3')
    form.append('model', LISTEN_MODEL)
    form.append('languages[]', 'hi')
    // The headline helps with names, but on noise the model may answer with the prompt itself: then once more without it.
    if (hint) form.append('prompt', `Hindi news. ${hint}`)
    form.append('response_format', 'json')
    try {
      const res = await fetch('https://api.openai.com/v1/audio/transcriptions', { method: 'POST', headers: { Authorization: `Bearer ${key}` }, body: form, signal: AbortSignal.timeout(60_000) })
      if (res.ok) {
        const text = String(((await res.json()) as { text?: string }).text ?? '').replace(/\s+/g, ' ').trim()
        if (hint && isEcho(text, hint)) { hint = ''; attempt--; continue }
        return { start: part.start, end: part.end, text }
      }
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

/** Tokens in, of those read from cache, and out. */
type Tokens = [number, number, number]

/** One desk looks at the video. The frames and the words come first and the task last, so later desks read them from cache. */
async function askDesk(desk: Desk, meta: VideoMeta, heard: Heard[], context: string, sheets: Sheet[], verdicts: DeskVerdict[], opts: ReviewOptions): Promise<{ verdict: DeskVerdict | null; failure: string; tokens: Tokens }> {
  const key = process.env.OPENAI_API_KEY
  if (!key) return { verdict: null, failure: 'OPENAI_API_KEY is not set', tokens: [0, 0, 0] }
  const model = opts.model || (meta.kind === 'card' ? CARD_MODEL : MODEL)
  const params = { max_completion_tokens: 8000, reasoning_effort: opts.effort || EFFORT }
  const frames = needsFrames(desk, meta.kind, heard) ? sheets.map((s) => ({ type: 'image_url', image_url: { url: `data:image/jpeg;base64,${s.jpg}`, detail: 'high' } })) : []
  const tokens: Tokens = [0, 0, 0]
  let failure = ''
  for (let attempt = 0; attempt < 2; attempt++) {
    if (attempt) await new Promise((r) => setTimeout(r, 3000))
    try {
      const res = await fetch('https://api.openai.com/v1/chat/completions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
        signal: AbortSignal.timeout(110_000),
        body: JSON.stringify({
          model,
          messages: [
            { role: 'system', content: systemPrompt(meta) },
            { role: 'user', content: [...frames, { type: 'text', text: context }, { type: 'text', text: deskPrompt(desk, meta, verdicts) }] },
          ],
          response_format: { type: 'json_object' },
          ...params,
        }),
      })
      if (!res.ok) {
        failure = `the ${desk} desk's model answered ${res.status}`
        console.warn(`Video quality: ${model} answered ${res.status}: ${(await res.text()).slice(0, 300)}`)
        if (res.status !== 429 && res.status < 500) break
        continue
      }
      const data = (await res.json()) as { choices?: { message?: { content?: string } }[]; usage?: { prompt_tokens?: number; completion_tokens?: number; prompt_tokens_details?: { cached_tokens?: number } } }
      tokens[0] += data.usage?.prompt_tokens ?? 0
      tokens[1] += data.usage?.prompt_tokens_details?.cached_tokens ?? 0
      tokens[2] += data.usage?.completion_tokens ?? 0
      const verdict = readDesk(desk, meta, data.choices?.[0]?.message?.content)
      if (verdict) return { verdict, failure: '', tokens }
      failure = `the ${desk} desk gave no readable answer`
      console.warn(`Video quality: unreadable ${desk} answer: ${String(data.choices?.[0]?.message?.content).slice(0, 500)}`)
    } catch (e) {
      failure = e instanceof Error && e.name === 'TimeoutError' ? `the ${desk} desk took too long` : `the ${desk} desk could not be reached`
    }
  }
  return { verdict: null, failure, tokens }
}

/**
 * The verdict on one finished video: the machine's rules, then the desks side by side, then the final editor when nobody has
 * stopped it. The desks look even when a rule already failed, so the next version is made knowing every fault. `kept`: desks that
 * passed this video before its last repair and whose part has not changed; they are not asked again (2 Jan 2027: asked again, the same
 * desk often found a new fault in the same pictures, and every look costs money). `keep` are those for the next repair.
 */
export async function reviewVideo(meta: VideoMeta, m: Measured, heard: Heard[], sheets: Sheet[], opts: ReviewOptions = {}, kept: DeskVerdict[] = []) {
  const measured = checkMeasured(meta.kind, m)
  const said = checkWords(meta, m, heard)
  const context = contextText(meta, m, heard, sheets.map((s) => s.times))
  const answers = await Promise.all(desksFor(meta.kind).filter((d) => !kept.some((k) => k.desk === d)).map((d) => askDesk(d, meta, heard, context, sheets, [], opts)))
  const verdicts: (DeskVerdict | null)[] = [...kept, ...answers.map((a) => a.verdict)]
  const fixes = Object.assign({}, measured.fixes, ...verdicts.map((v) => v?.fixes ?? {}))
  if (verdicts.every((v) => v?.pass) && !holdsBack(meta, [...measured.reasons, ...said.reasons, ...verdicts.flatMap((v) => v?.reasons ?? [])], fixes).length) {
    const final = await askDesk('final', meta, heard, context, sheets, verdicts.filter((v): v is DeskVerdict => !!v), opts)
    answers.push(final)
    verdicts.push(final.verdict)
  }
  const tokens = answers.reduce<Tokens>((a, x) => [a[0] + x.tokens[0], a[1] + x.tokens[1], a[2] + x.tokens[2]], [0, 0, 0])
  const d = decide(meta, measured, said, verdicts, answers.find((a) => !a.verdict)?.failure)
  return { ...d, tokens, asked: answers.length, keep: d.repair ? keptDesks(verdicts, d.fixes) : [] }
}

/** One question about words alone, answered in JSON; null when there is no readable answer. */
export async function askWords(system: string, user: string): Promise<unknown> {
  const key = process.env.OPENAI_API_KEY
  if (!key) return null
  try {
    const res = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
      signal: AbortSignal.timeout(90_000),
      body: JSON.stringify({ model: MODEL, messages: [{ role: 'system', content: system }, { role: 'user', content: user }], response_format: { type: 'json_object' }, max_completion_tokens: 4000, reasoning_effort: 'low' }),
    })
    if (!res.ok) { console.warn(`Video words: ${MODEL} answered ${res.status}: ${(await res.text()).slice(0, 200)}`); return null }
    const data = (await res.json()) as { choices?: { message?: { content?: string } }[] }
    return JSON.parse(data.choices?.[0]?.message?.content ?? 'null') as unknown
  } catch {
    return null
  }
}
