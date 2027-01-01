import 'server-only'
import { applyEdits, articleText, changeLine, deskPrompt, MAX_ROUNDS, neededEdits, readDesk, reasonsOf, systemPrompt, TEXT_DESKS, tooThin, type Desk, type DeskArticle, type DeskContext, type DeskVerdict, type Problem } from '@/lib/news/finalDesks'

/** The fact desk and the final editor weigh evidence; the headline and reader desks compare two short texts. */
const MODEL = process.env.OPENAI_DESK_MODEL || 'gpt-6.1-terra'
const LIGHT_MODEL = process.env.OPENAI_DESK_LIGHT_MODEL || MODEL
const EFFORT = process.env.OPENAI_DESK_EFFORT || 'low'
const TIMEOUT_MS = 70_000
/** Three full reports and two documents fit; anything longer is cut at the end, and the fact desk is told so. */
const MAX_MATERIAL = 48_000

export interface ReviewOptions {
  /** Time (ms) by which the answer must be there; a desk that cannot make it counts as not answered. */
  deadline?: number
  model?: string
  lightModel?: string
  effort?: string
}

export interface Review {
  outcome: 'pass' | 'corrected' | 'held' | 'error'
  /** The article with its corrections (the same article when there were none). */
  article: DeskArticle
  verdicts: DeskVerdict[]
  reasons: string[]
  changes: string[]
  /** Tokens in, of those read from cache, and out, per model. */
  tokens: Record<string, [number, number, number]>
}

type Answer = { verdict: DeskVerdict | null; failure: string }

async function askDesk(desk: Desk, a: DeskArticle, ctx: DeskContext, verdicts: DeskVerdict[], opts: ReviewOptions, tokens: Review['tokens'], earlier: Problem[] = []): Promise<Answer> {
  const key = process.env.OPENAI_API_KEY
  if (!key) return { verdict: null, failure: 'OPENAI_API_KEY is not set' }
  const model = desk === 'facts' || desk === 'final' ? opts.model || MODEL : opts.lightModel || LIGHT_MODEL
  const content = [
    ...(desk === 'facts' ? [`MATERIAL (what the article was written from${ctx.material.length > MAX_MATERIAL ? '; cut at the end' : ''}):\n${ctx.material.slice(0, MAX_MATERIAL)}\n\n=== END OF MATERIAL ===`] : []),
    `THE ARTICLE:\n${articleText(a)}\n\n=== END OF ARTICLE ===`,
    deskPrompt(desk, ctx, verdicts, earlier),
  ].map((text) => ({ type: 'text', text }))
  let failure = ''
  for (let attempt = 0; attempt < 2; attempt++) {
    const left = opts.deadline ? opts.deadline - Date.now() : TIMEOUT_MS
    if (left < 8000) return { verdict: null, failure: failure || 'no time left in this run' }
    if (attempt) await new Promise((r) => setTimeout(r, 1500))
    try {
      const res = await fetch('https://api.openai.com/v1/chat/completions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
        signal: AbortSignal.timeout(Math.min(TIMEOUT_MS, left)),
        body: JSON.stringify({
          model,
          messages: [{ role: 'system', content: systemPrompt(ctx) }, { role: 'user', content }],
          response_format: { type: 'json_object' },
          max_completion_tokens: 7000,
          reasoning_effort: opts.effort || EFFORT,
        }),
      })
      if (!res.ok) {
        failure = `the ${desk} desk's model answered ${res.status}`
        console.warn(`Final desks: ${model} answered ${res.status}: ${(await res.text()).slice(0, 300)}`)
        if (res.status !== 429 && res.status < 500) break
        continue
      }
      const data = (await res.json()) as { choices?: { message?: { content?: string } }[]; usage?: { prompt_tokens?: number; completion_tokens?: number; prompt_tokens_details?: { cached_tokens?: number } } }
      const t = (tokens[model] ??= [0, 0, 0])
      t[0] += data.usage?.prompt_tokens ?? 0
      t[1] += data.usage?.prompt_tokens_details?.cached_tokens ?? 0
      t[2] += data.usage?.completion_tokens ?? 0
      const verdict = readDesk(desk, a, data.choices?.[0]?.message?.content)
      if (verdict) return { verdict, failure: '' }
      failure = `the ${desk} desk gave no readable answer`
    } catch (e) {
      failure = e instanceof Error && e.name === 'TimeoutError' ? `the ${desk} desk took too long` : `the ${desk} desk could not be reached`
    }
  }
  return { verdict: null, failure }
}

/**
 * The team reads one article: the three desks side by side, then the final editor when none of them stopped it. What they stop is
 * corrected where the code allows the correction, and the desks that stopped it and the final editor read it again, MAX_ROUNDS
 * times at most; then the final editor alone may pass a last set of corrections. A correction that could not be made is not waved through: its desk reads the same fault again. Still not right:
 * `held`; a desk without an answer: `error`, never a pass.
 */
export async function reviewArticle(article: DeskArticle, ctx: DeskContext, opts: ReviewOptions = {}): Promise<Review> {
  const tokens: Review['tokens'] = {}
  const verdictOf = new Map<Desk, DeskVerdict>()
  const look = async (a: DeskArticle, desks: readonly Desk[], earlier: Problem[] = [], finalOnly = false): Promise<{ failure: string; failed: DeskVerdict[] }> => {
    const answers = await Promise.all(desks.map((d) => askDesk(d, a, ctx, [], opts, tokens, earlier.filter((p) => p.desk === d))))
    for (const x of answers) if (x.verdict) verdictOf.set(x.verdict.desk, x.verdict)
    const failure = answers.find((x) => !x.verdict)?.failure ?? ''
    if (failure) return { failure, failed: [] }
    const failed = finalOnly ? [] : TEXT_DESKS.flatMap((d) => verdictOf.get(d) ?? []).filter((v) => !v.pass)
    if (failed.length) return { failure: '', failed }
    const final = await askDesk('final', a, ctx, [...verdictOf.values()].filter((v) => v.desk !== 'final'), opts, tokens)
    if (!final.verdict) return { failure: final.failure, failed: [] }
    verdictOf.set('final', final.verdict)
    return { failure: '', failed: final.verdict.pass ? [] : [final.verdict] }
  }
  const done = (outcome: Review['outcome'], a: DeskArticle, reasons: string[], changes: string[]): Review => ({ outcome, article: a, verdicts: [...verdictOf.values()], reasons, changes, tokens })

  let seen = await look(article, TEXT_DESKS)
  if (seen.failure) return done('error', article, [seen.failure], [])
  if (!seen.failed.length) return done('pass', article, [], [])

  const reasons: string[] = []
  const changes: string[] = []
  const named: Problem[] = []
  let now = article
  for (let round = 0; round < MAX_ROUNDS; round++) {
    reasons.push(...reasonsOf(seen.failed))
    named.push(...seen.failed.flatMap((v) => v.problems.filter((p) => p.block)))
    const fixed = applyEdits(now, neededEdits(seen.failed), ctx)
    const refused = fixed.refused.map((r) => `correction not made: ${r.why}`)
    if (!fixed.applied.length) return done('held', article, [...reasonsOf(seen.failed), ...refused], changes)
    now = fixed.article
    changes.push(...fixed.applied.map(changeLine))
    if (tooThin(article, now)) return done('held', article, [...reasons, 'too little was left after the corrections'], changes)
    seen = await look(now, TEXT_DESKS.filter((d) => seen.failed.some((v) => v.desk === d)), named)
    if (seen.failure) return done('error', article, [seen.failure], [])
    if (!seen.failed.length) return done('corrected', now, reasons, changes)
  }
  // What is left after that is often one word ("allegedly"). When every fault has its correction and the code allows all of them,
  // they are made and the final editor alone decides on the whole; what that reading still names is corrected once more the same way.
  for (let last = 0; last < 2; last++) {
    const blocks = seen.failed.flatMap((v) => v.problems.filter((p) => p.block))
    const fixed = applyEdits(now, neededEdits(seen.failed), ctx)
    if (!blocks.length || blocks.some((p) => !p.fix) || fixed.refused.length || tooThin(article, fixed.article)) break
    now = fixed.article
    reasons.push(...reasonsOf(seen.failed))
    changes.push(...fixed.applied.map(changeLine))
    seen = await look(now, [], [], true)
    if (seen.failure) return done('error', article, [seen.failure], [])
    if (!seen.failed.length) return done('corrected', now, reasons, changes)
  }
  return done('held', article, [...reasonsOf(seen.failed), 'still not right after the corrections'], changes)
}
