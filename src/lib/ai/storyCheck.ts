import 'server-only'

/**
 * The picture desk for stories: a story that is drawn (not the video that already passed the quality gate) is looked at once before it
 * goes out. Same light model as the statement cards' check. No clear yes: the picture is not used.
 */
const MODEL = process.env.OPENAI_QUALITY_CARD_MODEL || 'gpt-6-luna'

const SYSTEM = [
  'You are the picture editor of a Hindi news brand, NewsEdition. You see one full-height picture that is about to go out as an Instagram and Facebook story.',
  'Say no only for a real fault a viewer would notice: words cut off, overlapping or running out of the frame; broken Hindi letters or boxes instead of letters; words too small or too faint to read on a phone; an unfinished or half-drawn picture; another news outlet\'s name or logo; blood or a badly hurt or dead person; words on the picture that do not match the headline you are given.',
  'A plain design, much empty space at the top and bottom (the app lays its own buttons there) and a blurred background are intended and fine.',
  'Answer in JSON: {"pass": true or false, "why": "one short sentence"}.',
].join('\n')

export function parseStoryVerdict(content: unknown): { pass: boolean; why: string } | null {
  try {
    const v = JSON.parse(String(content)) as { pass?: unknown; why?: unknown }
    return typeof v?.pass === 'boolean' ? { pass: v.pass, why: typeof v.why === 'string' ? v.why.slice(0, 200) : '' } : null
  } catch {
    return null
  }
}

/** Null when there is no usable answer after two tries: the caller then does not use the picture. */
export async function checkStoryPicture(jpg: Buffer, headline: string): Promise<{ pass: boolean; why: string } | null> {
  const key = process.env.OPENAI_API_KEY
  if (!key) return null
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await fetch('https://api.openai.com/v1/chat/completions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
        signal: AbortSignal.timeout(40_000),
        body: JSON.stringify({
          model: MODEL,
          messages: [
            { role: 'system', content: SYSTEM },
            { role: 'user', content: [{ type: 'text', text: `Headline: ${headline}` }, { type: 'image_url', image_url: { url: `data:image/jpeg;base64,${jpg.toString('base64')}`, detail: 'high' } }] },
          ],
          response_format: { type: 'json_object' },
          max_completion_tokens: 2500,
          reasoning_effort: 'low',
        }),
      })
      if (!res.ok) {
        console.warn(`Story picture check: ${MODEL} answered ${res.status}: ${(await res.text()).slice(0, 200)}`)
        if (res.status !== 429 && res.status < 500) return null
        continue
      }
      const data = (await res.json()) as { choices?: { message?: { content?: string } }[] }
      const verdict = parseStoryVerdict(data.choices?.[0]?.message?.content)
      if (verdict) return verdict
    } catch (e) {
      console.warn('Story picture check not reached:', e instanceof Error ? e.message : e)
    }
  }
  return null
}
