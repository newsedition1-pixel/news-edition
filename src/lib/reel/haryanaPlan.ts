/**
 * The script of a Haryana news package (owner 31 Dec 2026: "Daily 2 Haryana k news package add krdo", "news package me public
 * reaction bhi mil jaaye to best rhega"): one Haryana story told by our narrator over the story's own pictures, with the people
 * concerned speaking in their own voice in between. ians/haryana-package.mjs sends the clip's headline, IANS's text and the timed
 * transcript; the model writes the lines and says which transcript lines are a person speaking. Built and checked here (pure,
 * unit-tested); every line is then checked against the source by a second call.
 *
 * An IANS package already carries the agency's own narrator, so a "byte" must be a person of the story (police officer, victim,
 * witness, resident), never that narrator. A line on a crime says what the police say, and nobody accused is named.
 */
import { blockedReason } from '../quotes/quotes'

export interface StorySegment {
  /** Position in the list sent to the model. */
  i: number
  /** Which clip: 0 the story, 1 a public-reaction clip, 2 the other side's answer in a political story. */
  clip: number
  start: number
  end: number
  text: string
}

export interface StorySource {
  title: string
  text: string
  place: string
  /** Haryana politics (owner 1 Jan 2027: "political news package bhi rakhna hai"). */
  politics?: boolean
  /** A leader speaks in the clip, so the package must carry their own voice. */
  voice?: boolean
  /** Headline and text of the other side's clip. */
  second?: string
  /** Why the quality check stopped an earlier version of this story. */
  note?: string
  segments: StorySegment[]
}

export interface StoryByte {
  clip: number
  start: number
  end: number
  speaker: string
  /** 'public' = an ordinary person (resident, witness, family), shown as जनता की राय / प्रत्यक्षदर्शी. */
  role: 'official' | 'public'
  headline: string
  captions: { start: number; end: number; text: string }[]
}

export interface StoryPlan {
  hook: string
  headline: string
  /** Narrator lines in order; bytes[k] plays after line k + 1 (the first line always opens). */
  lines: string[]
  bytes: (StoryByte | null)[]
  outro: string
  /** Figures of one narrator line (0-based), shown big while that line is spoken (political stories). */
  card?: { line: number; items: StoryFigure[] }
}

export interface StoryFigure {
  label: string
  /** As the source gives it: "903.94 करोड़". */
  value: string
}

const DEV = /[\u0900-\u097F]/
const BAD = /(साबित हो|गद्दार|देशद्रोही|दरिंदा|हैवान|राक्षस|IANS|आईएएनएस|\bAI\b|एजेंसी|https?:|www\.)/i
const CRIME = /(पुलिस|गिरफ्तार|आरोपी|आरोप|फायरिंग|गोली|हत्या|लूट|चोरी|ठगी|तस्कर|बदमाश|हमला|मारपीट|फरार|मुकदमा|केस दर्ज)/
const CLAIMED = /(कहा|कहना|बोले|बोलीं|आरोप|दावा|बताया|के मुताबिक|के अनुसार|पलटवार|निशाना)/
const SAID = /(आरोप|पुलिस|के मुताबिक|के अनुसार|बताया|संदिग्ध|आरोपी)/

export const LINES_MIN = 2
export const LINES_MAX = 4
/** All narrator lines together: about 40 seconds of speech. */
export const NARRATION_MAX = 620
const BYTE_MIN_S = 3
const BYTE_MAX_S = 16
const BYTES_MAX_S = 28

export function storyPrompt(src: StorySource): { system: string; user: string } {
  return {
    system: [
      'You write the script of a 45 to 70 second Hindi news short for viewers in Haryana. A narrator tells one story over its own pictures; the people concerned speak in between in their own recorded voice.',
      'Use ONLY facts stated in the source below (headline, text, transcript). No opinion, no guess, no advice, no number, name, place or date that is not there. Simple spoken Hindi in Devanagari, short sentences.',
      'Crime: write what the police or the complainant say ("पुलिस के मुताबिक", "आरोप है कि"). Never name an accused or a suspect, never call anyone guilty. Never name a child. No insult, no gory detail.',
      ...(src.politics
        ? [
            'This is a POLITICAL story. Give every claim, charge and promise to the leader who made it ("सुरजेवाला ने आरोप लगाया कि", "मुख्यमंत्री ने कहा कि"); a claim is never told as a fact, in the hook and headline too (use a question or "का आरोप", "का दावा"). Take no side, praise nobody, mock nobody. Name each leader with their post or party as the source gives it. No religious group, no caste, no insult.',
            'Use the leader\'s own recorded words as a byte. When the transcript also has the other side\'s clip, give both sides one byte each and introduce both evenly; when it has not, never say or suggest that the other side is silent.',
            'When the news is a sum or another figure, say it in the first or second line, never only at the end.',
            '"card": the figures of ONE narrator line, shown big while it is spoken: {"line": number of that line (1 = the first), "items": [{"label": what the figure is, Hindi, at most 24 characters ("पहली किस्त"), "value": the figure with its unit exactly as the source gives it ("576.32 करोड़ रुपये")}]}, two or three figures, in the order they are spoken. null when no line has two figures worth showing.',
          ]
        : []),
      '"hook": the question or line shown big in the first two seconds, at most 9 words, that makes a Haryana viewer stop; true to the source, no exaggeration.',
      '"headline": what happened, at most 10 words, for the top of the screen, starting with the place.',
      `"lines": ${LINES_MIN} to ${LINES_MAX} narrator lines, each one to three sentences and at most 190 characters, at most ${NARRATION_MAX} characters in all. The first says what happened and where. The last says where the matter stands now. A line just before a person speaks ends by introducing that person ("एसपी करण गोयल ने बताया।"), using the name only if the source gives it; when the line already names that person, it needs no second sentence for that.`,
      '"bytes": at most 2 places where a person of the story speaks. The transcript also holds a news agency narrator who describes events in the third person: that voice is NEVER a byte. A byte is a police officer, official, victim, witness, family member, player, farmer or resident speaking for themselves. Each: {"after": number of the line it follows (1 = after the first line), "from": first transcript number, "to": last transcript number, "speaker": name and post or who they are, "role": "official" or "public", "headline": the main thing they say, at most 9 words}. Consecutive transcript lines of one speaker, 4 to 15 seconds, the most telling part. Prefer an ordinary person ("public") when one speaks. If you are not sure a line is a person of the story, leave it out; an empty list is fine.',
      'The narrator never says what the person then says in their own voice: the line before a byte only introduces the person and the subject, and the line after it brings something new.',
      '"outro": a short open Hindi question to the viewer about this story, at most 8 words.',
      'Answer JSON only: {"hook":"","headline":"","lines":[""],"bytes":[],"outro":""' + (src.politics ? ',"card":null' : '') + '}.',
    ].join('\n'),
    user: `${src.note ? `An earlier version of this story was stopped by the quality check for: ${src.note}\nWrite it so that this does not happen again.\n\n` : ''}Place: ${src.place}\nHeadline: ${src.title}\nText: ${src.text.replace(/\s+/g, ' ').slice(0, 2500)}${src.second ? `\nThe other side\'s clip: ${src.second.replace(/\s+/g, ' ')}` : ''}\n\nTranscript (number [clip, seconds]: words):\n${src.segments.map((s) => `${s.i} [${s.clip === 1 ? 'public-reaction clip' : s.clip === 2 ? 'the other side\'s clip' : 'story clip'}, ${s.start.toFixed(1)}-${s.end.toFixed(1)}]: ${s.text}`).join('\n') || '(none)'}`,
  }
}

const clean = (v: unknown) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : '')
const latin = (s: string) => s.replace(/[०-९]/g, (d) => String('०१२३४५६७८९'.indexOf(d))).replace(/(\d),(?=\d)/g, '$1')

/** Numbers in our words that the source never says. */
export function strayNumbers(ours: string, source: string): string[] {
  const known = new Set(latin(source).match(/\d+/g) ?? [])
  return [...new Set((latin(ours).match(/\d+/g) ?? []).filter((n) => !known.has(n)))]
}

/**
 * Large sums as a narrator says them: "903.94 करोड़" becomes "करीब 904 करोड़". On 1 Jan 2027 the quality check heard "903.90" in the
 * narrator's voice and refused the package; paise of a crore mean nothing to a listener either. Small figures (2.5 लाख, 7.3
 * प्रतिशत) keep their decimals. Done after the fact check, which compares with the source's exact figures.
 */
export function roundSpoken(text: string): string {
  return text.replace(/(करीब |लगभग |क़रीब )?(₹ ?)?(\d[\d,]*)\.(\d+)(?= ?(?:करोड़|लाख|हज़ार|हजार))/g, (all, about: string | undefined, rs: string | undefined, whole: string, rest: string) => {
    const n = Number(`${whole.replace(/,/g, '')}.${rest}`)
    if (!(n >= 100)) return all
    return `${about ?? 'करीब '}${rs ?? ''}${Math.round(n).toLocaleString('en-IN')}`
  })
}

const sourceText = (src: StorySource) => `${src.title}\n${src.text}\n${src.second ?? ''}\n${src.segments.map((s) => s.text).join('\n')}`

/** The site's own rule for statements (lib/quotes, `blockedReason`): no religious group, no caste, no call to violence. A police story may say that shots were fired. */
function blockedFor(src: StorySource, text: string): string | null {
  const why = blockedReason(text)
  return why && (src.politics || !/violence/.test(why)) ? why : null
}

const plainWords = (s: string) => latin(s).replace(/[^\u0900-\u0963\u0970-\u097Fa-zA-Z0-9\s]/g, ' ').split(/\s+/).filter(Boolean)

/**
 * Narrator lines (0-based) that say again what a person of the story says themselves: five words in a row, or most of the line's
 * longer words. On 2 Jan 2027 the chief minister explained the share in the stamp duty and the narrator then told it once more.
 */
export function repeatedLines(lines: string[], bytes: (StoryByte | null)[]): number[] {
  const said = bytes.filter((b): b is StoryByte => !!b).map((b) => plainWords(b.captions.map((c) => c.text).join(' ')))
  return lines.flatMap((line, i) => {
    const w = plainWords(line)
    const long = [...new Set(w.filter((x) => x.length >= 4))]
    const twice = said.some((s) => {
      const run = ` ${s.join(' ')} `
      if (w.some((_, k) => k + 5 <= w.length && run.includes(` ${w.slice(k, k + 5).join(' ')} `))) return true
      return long.length >= 6 && long.filter((x) => s.includes(x)).length / long.length >= 0.6
    })
    return twice ? [i] : []
  })
}

/** The number card, or null: two or three figures, each in the source and in the line it belongs to. A bad one is left out, not an error. */
export function readCard(raw: unknown, lines: string[], src: StorySource): { line: number; items: StoryFigure[] } | null {
  const c = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const line = Number(c.line) - 1
  if (!src.politics || !Number.isInteger(line) || !lines[line] || !Array.isArray(c.items)) return null
  const items = c.items.slice(0, 3).map((x) => ({ label: clean((x as StoryFigure)?.label), value: clean((x as StoryFigure)?.value).replace(/ ?(?:रुपये|रुपए|रूपये)$/, '') }))
  const figures = (s: string) => latin(s).match(/\d+(?:\.\d+)?/g) ?? []
  const said = new Set(figures(lines[line]))
  const known = new Set(figures(sourceText(src)))
  const good = (x: StoryFigure) => DEV.test(x.label) && x.label.length <= 28 && !/\d{3}/.test(latin(x.label)) && x.value.length <= 22 && /^₹? ?[\d०-९]/.test(x.value)
    && figures(x.value).length === 1 && figures(x.value).every((n) => known.has(n) && said.has(n)) && !BAD.test(`${x.label} ${x.value}`) && !blockedFor(src, `${x.label} ${x.value}`)
  if (items.length < 2 || !items.every(good) || new Set(items.map((x) => x.value)).size < items.length) return null
  return { line, items }
}

/** The model's script, checked. `plan` is null when it cannot be used; `issues` say why, for one more try. `strict` (the first try) also sends back a narrator who repeats a person; alone that is a small fault, so the last try may keep it. */
export function checkStory(raw: unknown, src: StorySource, strict = false): { plan: StoryPlan | null; issues: string[] } {
  const v = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const issues: string[] = []
  const hook = clean(v.hook)
  const headline = clean(v.headline)
  const outro = clean(v.outro)
  const lines = (Array.isArray(v.lines) ? v.lines : []).map(clean).filter(Boolean)
  const short: [string, string, number][] = [['hook', hook, 62], ['headline', headline, 85], ['outro', outro, 60]]
  for (const [name, s, max] of short) if (!s || !DEV.test(s) || s.length > max) issues.push(`${name}: Hindi, at most ${max} characters`)
  if (outro && !/[?？]$/.test(outro)) issues.push('outro: end it with a question mark')
  if (lines.length < LINES_MIN || lines.length > LINES_MAX) issues.push(`lines: ${LINES_MIN} to ${LINES_MAX}`)
  if (lines.some((l) => !DEV.test(l) || l.length > 230)) issues.push('lines: each in Hindi, at most 190 characters')
  if (lines.join('').length > NARRATION_MAX) issues.push(`lines: at most ${NARRATION_MAX} characters in all`)
  const all = [hook, headline, outro, ...lines].join('\n')
  if (BAD.test(all)) issues.push('no insult, no agency name, no link, no claim that something is proved')
  const blocked = blockedFor(src, all)
  if (blocked) issues.push(`the script ${blocked}: leave that out`)
  if (src.politics && lines.length && !CLAIMED.test(lines.join('\n'))) issues.push('a political story must say who claims what (ने कहा, का आरोप, का दावा)')
  const stray = strayNumbers(all, sourceText(src))
  if (stray.length) issues.push(`numbers that are not in the source: ${stray.slice(0, 5).join(', ')}`)
  if (CRIME.test(src.title) && lines.length && !SAID.test(lines.join('\n'))) issues.push('a crime story must say who says so (पुलिस के मुताबिक, आरोप है कि)')
  if (issues.length) return { plan: null, issues }

  // Bytes: whole transcript lines of one clip, one after another, inside the length limits. A bad one is left out, not an error.
  const bytes: (StoryByte | null)[] = lines.map(() => null)
  const byNo = new Map(src.segments.map((s) => [s.i, s]))
  const used: [number, number][] = []
  let total = 0
  for (const b of (Array.isArray(v.bytes) ? v.bytes : []).slice(0, 3)) {
    const r = (b && typeof b === 'object' ? b : {}) as Record<string, unknown>
    const from = Number(r.from)
    const to = Number(r.to)
    // After the last line nothing follows: the story closes with the narrator (sign-off and question).
    const slot = Math.min(Math.max(Math.round(Number(r.after)) || 1, 1), lines.length - 1) - 1
    if (!Number.isInteger(from) || !Number.isInteger(to) || to < from || to - from > 12 || bytes[slot]) continue
    let segs = Array.from({ length: to - from + 1 }, (_, k) => byNo.get(from + k)).filter((s): s is StorySegment => !!s)
    if (segs.length !== to - from + 1 || segs.some((s) => s.clip !== segs[0].clip) || used.some(([a, z]) => from <= z && to >= a)) continue
    while (segs.length > 1 && segs[segs.length - 1].end - segs[0].start > BYTE_MAX_S) segs = segs.slice(0, -1)
    const start = segs[0].start
    const end = segs[segs.length - 1].end
    const speaker = clean(r.speaker).slice(0, 60)
    const say = clean(r.headline)
    if (end - start < BYTE_MIN_S || end - start > BYTE_MAX_S || total + end - start > BYTES_MAX_S || !speaker || BAD.test(`${speaker} ${say}`) || blockedFor(src, `${speaker} ${say} ${segs.map((s) => s.text).join(' ')}`)) continue
    const role = r.role === 'public' || segs[0].clip === 1 ? 'public' : 'official'
    const words = say && DEV.test(say) && say.length <= 80 && !strayNumbers(say, sourceText(src)).length ? say : ''
    const who = role === 'public' && segs[0].clip === 1 ? 'जनता की राय' : speaker
    bytes[slot] = { clip: segs[0].clip, start, end, speaker, role, headline: words ? `${who}: “${words}”` : who, captions: segs.map((s) => ({ start: Math.round((s.start - start) * 100) / 100, end: Math.round((s.end - start) * 100) / 100, text: s.text })) }
    used.push([from, to])
    total += end - start
  }
  if (src.voice && !bytes.some(Boolean)) return { plan: null, issues: ['bytes: the leader speaks in this clip, so give their own words as a byte'] }
  const twice = strict ? repeatedLines(lines, bytes) : []
  if (twice.length) return { plan: null, issues: [`line ${twice.map((i) => i + 1).join(' and ')}: the person says this themselves in the byte; only introduce them there, and give another fact from the source in place of the repetition`] }
  const card = readCard(v.card, lines, src)
  return { plan: { hook, headline, lines, bytes, outro, ...(card ? { card } : {}) }, issues: [] }
}

/** The second call: is each line true to the source, and is each byte really a person of the story? */
export function storyFactPrompt(plan: StoryPlan, src: StorySource): { system: string; user: string } {
  const lines = [plan.hook, plan.headline, ...plan.lines, ...(plan.card ? [`On-screen figures: ${plan.card.items.map((x) => `${x.label}: ${x.value}`).join('; ')}`] : [])]
  const bytes = plan.bytes.filter((b): b is StoryByte => !!b)
  return {
    system: 'You check a Hindi news script against its source. "lines": for each numbered line, true only if every fact in it (who, what, where, when, any number, and who is said to have done it) is stated in the source, and no accused person is named or called guilty; a question is true when what it assumes is in the source; a politician\'s claim or charge told as a fact, without saying who claims it, is false. "bytes": for each numbered quote, true only if the words are a person of the story speaking for themselves or in their official role, and false if they read like a news narrator describing events or if the named speaker does not fit the source. Answer JSON only: {"lines":[true],"bytes":[true]}.',
    user: `Source\nHeadline: ${src.title}\nText: ${src.text.replace(/\s+/g, ' ').slice(0, 2500)}${src.second ? `\nThe other side: ${src.second.replace(/\s+/g, ' ')}` : ''}\nTranscript: ${src.segments.map((s) => s.text).join(' ').slice(0, 5000)}\n\nLines:\n${lines.map((l, i) => `${i}: ${l}`).join('\n')}\n\nQuotes:\n${bytes.map((b, i) => `${i}: ${b.speaker}: ${b.captions.map((c) => c.text).join(' ')}`).join('\n') || '(none)'}`,
  }
}

/**
 * The script after the check. The hook, the headline and the first line must hold, or there is no package; another line that
 * does not hold is dropped with the byte it introduced, and at least two lines must be left. No answer = no package.
 */
export function applyStoryFacts(plan: StoryPlan, raw: unknown, voice = false): { plan: StoryPlan | null; issues: string[] } {
  const v = (raw && typeof raw === 'object' ? raw : {}) as { lines?: unknown; bytes?: unknown }
  if (!Array.isArray(v.lines)) return { plan: null, issues: ['the fact check did not answer'] }
  const ok = (i: number) => (v.lines as unknown[])[i] === true
  const names = ['hook', 'headline', 'line 1']
  const bad = names.filter((_, i) => !ok(i))
  if (bad.length) return { plan: null, issues: bad.map((n) => `${n}: says something the source does not`) }
  const verdict = Array.isArray(v.bytes) ? (v.bytes as unknown[]) : []
  let k = 0
  const bytes = plan.bytes.map((b) => (b ? (verdict[k++] === true ? b : null) : null))
  const keep = plan.lines.map((_, i) => ok(i + 2))
  const lines = plan.lines.filter((_, i) => keep[i])
  if (lines.length < LINES_MIN) return { plan: null, issues: ['too few lines the source supports'] }
  const kept = bytes.filter((_, i) => keep[i])
  kept[kept.length - 1] = null // the narrator always closes
  if (voice && !kept.some(Boolean)) return { plan: null, issues: ['the leader\'s own words did not pass: choose lines where they clearly speak themselves'] }
  // The card goes with its line, and only when the check says its labels fit its figures.
  const { card, ...rest } = plan
  const shown = card && keep[card.line] && ok(plan.lines.length + 2) ? { card: { ...card, line: keep.slice(0, card.line).filter(Boolean).length } } : {}
  return { plan: { ...rest, lines: lines.map(roundSpoken), bytes: kept, ...shown }, issues: [] }
}

/** What the workflow sent, read safely; null when it is unusable. */
export function readSource(body: unknown): StorySource | null {
  const b = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>
  const title = clean(b.title).slice(0, 200)
  const text = typeof b.text === 'string' ? b.text.slice(0, 4000) : ''
  if (!title || !text.trim()) return null
  const segments = (Array.isArray(b.segments) ? b.segments : []).slice(0, 90).flatMap((s, i) => {
    const r = (s && typeof s === 'object' ? s : {}) as Record<string, unknown>
    const start = Number(r.start)
    const end = Number(r.end)
    const t = clean(r.text).slice(0, 300)
    return Number.isFinite(start) && Number.isFinite(end) && end > start && t ? [{ i, clip: r.clip === 1 ? 1 : r.clip === 2 ? 2 : 0, start, end, text: t }] : []
  })
  return { title, text, note: clean(b.note).slice(0, 400), place: clean(b.place).slice(0, 40) || 'हरियाणा', politics: b.politics === true, voice: b.voice === true, second: typeof b.second === 'string' ? b.second.slice(0, 1500) : '', segments }
}
