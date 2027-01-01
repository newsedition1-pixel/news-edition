/**
 * Which OpenAI text model does which job. Pure (no 'server-only'), unit-tested.
 *
 * OpenAI shuts down gpt-4o, gpt-4o-mini, gpt-4.1 and gpt-4.1-mini on 14 Jan 2027 (its deprecations page, read 1 Jan 2027). The site's
 * OPENAI_TEXT_MODEL is gpt-4.1, so from that day no article, tweet, headline check or video script would be written. A setting that
 * still names one of them gets the replacement here, as lib/social/xvoice.ts does for the retired speech models, so nothing has to be
 * changed in Vercel on the day.
 *
 * - `writer`: everything that ran on gpt-4.1 (articles, fact audit, posts, scripts, magazine, picture checks) -> gpt-6.1-terra, the
 *   model that the final desks and the video check already use.
 * - `small`: what ran on gpt-4.1-mini (clip translation and match) -> gpt-6-luna, OpenAI's own suggestion.
 */
export const WRITER_MODEL = 'gpt-6.1-terra'
export const SMALL_MODEL = 'gpt-6-luna'

const RETIRED = /^(gpt-3\.5|gpt-4)([.o-]|$)/i

export function isRetiredModel(model: string): boolean {
  return RETIRED.test(model.trim())
}

/** The first setting that is filled in, unless it names a retired model; then, and with no setting, the job's own model. */
export function textModel(job: 'writer' | 'small', ...settings: (string | undefined)[]): string {
  const own = settings.map((s) => (s ?? '').trim()).find(Boolean)
  return own && !isRetiredModel(own) ? own : job === 'writer' ? WRITER_MODEL : SMALL_MODEL
}

/** GPT-5, GPT-6 and o-series models reject temperature, presence_penalty and max_tokens, and spend part of the budget on reasoning. */
export function isReasoningModel(model: string): boolean {
  return /^(o\d|gpt-([5-9]|\d{2,}))/i.test(model)
}
