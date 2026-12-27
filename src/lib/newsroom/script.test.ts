import test from 'node:test'
import assert from 'node:assert/strict'
import {
  brollTerms,
  SHORT_MAX_S, appealScore, regionScore, planShorts, shortSeconds, shortSpec, NEWSROOM_REUSE_MS, addNewsroomEntry, buildScriptPrompt, checkScript, parseNewsroomLog, parseScript, pickNewsroomRows,
  speechSeconds, storyText, uploadWords, usedRecently, type NewsroomLogEntry, type NewsroomRow,
} from './script'
import { finishInstagramReel, sendFacebookVideo, sendInstagramReel } from './meta'
import type { ChannelConfig } from '../social/channels'

const NOW = new Date('2026-12-20T06:00:00Z')
const para = 'Canada has offered to invest 250 billion dollars in India over 15 years under the proposed trade pact, Commerce Minister Piyush Goyal said on Thursday. Bilateral trade is targeted at 50 billion dollars by 2030. '
const content = `<p>${para.repeat(12)}</p><div class="article-sources"><p>Source: The Indian Express.</p></div>`

function row(over: Partial<NewsroomRow> = {}): NewsroomRow {
  return {
    id: 1, slug: 'canada-cepa', title: 'Canada offers $250 billion investment to India', excerpt: 'Canada offered 250 billion dollars.', content,
    isBreaking: false, isFeatured: false, publishedAt: new Date('2026-12-20T02:00:00Z'), categorySlug: 'business', categoryName: 'Business', ...over,
  }
}

test('pickNewsroomRows: ranks breaking and featured first, skips old, thin, sensitive and recently used stories', () => {
  const rows = [
    row({ id: 1, slug: 'a' }),
    row({ id: 2, slug: 'b', isBreaking: true }),
    row({ id: 3, slug: 'c', publishedAt: new Date('2026-12-17T00:00:00Z') }),
    row({ id: 4, slug: 'd', content: '<p>Too short.</p>' }),
    row({ id: 5, slug: 'e', title: 'Man arrested for murder in Delhi' }),
    row({ id: 6, slug: 'f', isFeatured: true }),
  ]
  const log: NewsroomLogEntry[] = [{ articleId: 6, slug: 'f', lang: 'en', at: new Date(NOW.getTime() - 3_600_000).toISOString(), title: 't' }]
  assert.deepEqual(pickNewsroomRows(rows, log, NOW).map((r) => r.id), [2, 1])
})

test('pickNewsroomRows: a full story from earlier today or yesterday still gets a video (19:30 slot on 20 Dec found none)', () => {
  const evening = new Date('2026-12-20T14:00:00Z')
  const rows = [row({ id: 7, slug: 'g', publishedAt: new Date('2026-12-19T20:00:00Z') }), row({ id: 8, slug: 'h', publishedAt: new Date('2026-12-18T10:00:00Z') })]
  assert.deepEqual(pickNewsroomRows(rows, [], evening).map((r) => r.id), [7])
})

test('usedRecently: a story can come back after the reuse window', () => {
  const old: NewsroomLogEntry = { articleId: 9, slug: 'x', lang: 'hi', at: new Date(NOW.getTime() - NEWSROOM_REUSE_MS - 1000).toISOString(), title: 't' }
  assert.equal(usedRecently([old], 9, NOW), false)
  assert.equal(usedRecently([{ ...old, at: NOW.toISOString() }], 9, NOW), true)
})

test('newsroom log: parses safely and keeps one entry per story and language', () => {
  assert.deepEqual(parseNewsroomLog('nope'), [])
  assert.deepEqual(parseNewsroomLog('{"a":1}'), [])
  const a: NewsroomLogEntry = { articleId: 1, slug: 'a', lang: 'hi', at: NOW.toISOString(), title: 'one' }
  const log = addNewsroomEntry(addNewsroomEntry([], a), { ...a, title: 'two' })
  assert.equal(log.length, 1)
  assert.equal(log[0].title, 'two')
  assert.equal(addNewsroomEntry(log, { ...a, lang: 'en' }).length, 2)
})

test('storyText drops the sources block', () => {
  const t = storyText(content)
  assert.ok(t.includes('Piyush Goyal'))
  assert.ok(!t.includes('Indian Express'))
})

test('buildScriptPrompt asks for Devanagari Hindi or English and forbids naming sources', () => {
  const hi = buildScriptPrompt({ title: 't', text: 'x', categoryName: null }, 'hi')
  assert.match(hi.system, /Devanagari/)
  assert.match(hi.system, /never name any newspaper/)
  assert.doesNotMatch(buildScriptPrompt({ title: 't', text: 'x', categoryName: null }, 'en').system, /Devanagari/)
})

const words = (n: number) => Array.from({ length: n }, (_, i) => (i % 7 === 0 ? 'investment' : 'trade')).join(' ') + '.'

function goodRaw(over: Record<string, unknown> = {}) {
  return {
    topic: 'India-Canada pact',
    title: 'Canada offers $250 billion to India: what it means',
    summary: 'Canada has offered to invest 250 billion dollars in India over 15 years.',
    hashtags: ['#India Canada', 'Trade'],
    ticker: ['250 billion dollars over 15 years', 'Trade target 50 billion by 2030', 'Pact proposed'],
    segments: [
      { id: 'open', role: 'anchor', strap: 'Big offer', text: words(35) },
      { id: 'what', role: 'vo', strap: 'What happened', text: words(45), visual: { kind: 'headline', kicker: 'What', title: 'Canada: $250 billion in 15 years' } },
      { id: 'numbers', role: 'vo', text: words(40), visual: { kind: 'compare', title: 'Targets', unit: 'bn $', items: [{ label: 'Investment', value: 250, highlight: true }, { label: 'Trade by 2030', value: 50 }] } },
      { id: 'context', role: 'vo', text: words(45), visual: { kind: 'points', title: 'How it works', points: ['Direct investment', 'Long term'] } },
      { id: 'proscons', role: 'vo', text: words(45), visual: { kind: 'proscons', title: 'Merits and demerits', prosLabel: 'Merits', consLabel: 'Demerits', pros: ['Jobs', 'Capital'], cons: ['Slow', 'Not binding'] } },
      { id: 'close', role: 'anchor', text: words(25) },
    ],
    ...over,
  }
}

test('parseScript + checkScript: a well-formed English script passes', () => {
  const s = parseScript(goodRaw(), 'en')
  assert.ok(s)
  assert.deepEqual(s.hashtags, ['IndiaCanada', 'Trade'])
  assert.equal(s.spec.aiBadge, 'AI anchor')
  assert.deepEqual(checkScript(s, { text: storyText(content), content }), [])
})

test('checkScript: catches invented figures, a named source, a missing anchor close and a wrong length', () => {
  const raw = goodRaw()
  const segs = raw.segments as Record<string, unknown>[]
  segs[2] = { ...segs[2], visual: { kind: 'number', value: '₹9,999 crore', label: 'cost' } }
  segs[1] = { ...segs[1], text: `${words(40)} The Indian Express reported it.` }
  segs[5] = { ...segs[5], role: 'vo' }
  const s = parseScript(raw, 'en')
  assert.ok(s)
  const issues = checkScript(s, { text: storyText(content), content }).join(' | ')
  assert.match(issues, /figure 9999/)
  assert.match(issues, /The Indian Express/)
  assert.match(issues, /last segment must be the anchor/)
  const tooShort = parseScript(goodRaw({ segments: (goodRaw().segments as Record<string, unknown>[]).map((x) => ({ ...x, text: 'Short line.' })) }), 'en')
  assert.ok(tooShort)
  assert.match(checkScript(tooShort, { text: storyText(content), content }).join(' '), /reads in about/)
})

test('checkScript: a Hindi script must be in Devanagari', () => {
  const s = parseScript(goodRaw(), 'hi')
  assert.ok(s)
  assert.match(checkScript(s, { text: storyText(content), content }).join(' '), /Devanagari/)
})

test('parseScript: makes segment ids unique and drops invalid visuals', () => {
  const s = parseScript({ topic: 't', segments: [{ id: 'a', role: 'vo', text: 'x', visual: { kind: 'video', src: 'x' } }, { id: 'a', role: 'vo', text: 'y' }] }, 'en')
  assert.ok(s)
  assert.deepEqual(s.spec.segments.map((x) => x.id), ['a', 'ax'])
  assert.equal(s.spec.segments[0].visual, undefined)
  assert.equal(parseScript('nope', 'en'), null)
})

test('speechSeconds uses characters for Hindi and words for English', () => {
  assert.ok(Math.abs(speechSeconds('क'.repeat(148), 'hi') - 10) < 0.01)
  assert.ok(Math.abs(speechSeconds(words(26), 'en') - 10) < 0.5)
})

test('uploadWords: every upload carries the AI disclosure and the story link', () => {
  const s = parseScript(goodRaw(), 'hi')
  assert.ok(s)
  const w = uploadWords(s, 'https://newsedition.in/article/canada-cepa')
  assert.match(w.youtube.description, /AI-generated presenter/)
  assert.match(w.youtube.description, /newsedition\.in\/article\/canada-cepa/)
  assert.match(w.caption, /AI-generated presenter/)
  assert.ok(w.shorts.length >= 2)
  assert.match(w.shorts[0].youtube.title, /#Shorts$/)
  assert.match(w.shorts[0].caption, /AI-generated presenter/)
  assert.ok(w.youtube.title.length <= 100)
})

const cfg: ChannelConfig = { graphVersion: 'v23.0', xLinkMode: 'top', facebook: { pageId: 'P1', token: 'tok' }, instagram: { accountId: 'IG1', token: 'tok' } }

function fakeFetch(answers: Record<string, unknown>[]) {
  const calls: string[] = []
  const fetch = async (url: string) => {
    calls.push(url)
    return new Response(JSON.stringify(answers.shift() ?? {}), { status: 200 })
  }
  return { calls, fetch }
}

test('sendInstagramReel: creates a Reel container, waits for it and publishes', async () => {
  const f = fakeFetch([{ id: 'C1' }, { status_code: 'IN_PROGRESS' }, { status_code: 'FINISHED' }, { id: 'M1' }])
  const r = await sendInstagramReel(cfg, { url: 'https://x.public.blob.vercel-storage.com/newsroom/a.mp4', caption: 'c' }, { fetch: f.fetch, sleep: async () => {} })
  assert.deepEqual(r, { ok: true, ref: 'M1' })
  assert.match(f.calls[0], /IG1\/media$/)
  assert.match(f.calls[3], /media_publish$/)
})

test('finishInstagramReel: hands back pending when the video is still processing', async () => {
  const f = fakeFetch([{ status_code: 'IN_PROGRESS' }])
  const r = await finishInstagramReel(cfg, 'C1', { fetch: f.fetch, sleep: async () => {}, waitMs: 0 })
  assert.deepEqual(r, { ok: false, pending: 'C1' })
})

test('sendFacebookVideo: posts the file URL to the Page', async () => {
  const f = fakeFetch([{ id: 'V1' }])
  const r = await sendFacebookVideo(cfg, { url: 'https://x/a.mp4', title: 't', description: 'd' }, { fetch: f.fetch })
  assert.deepEqual(r, { ok: true, ref: 'V1' })
  assert.match(f.calls[0], /graph-video\.facebook\.com\/v23\.0\/P1\/videos$/)
  assert.equal((await sendFacebookVideo({ graphVersion: 'v23.0', xLinkMode: 'top' }, { url: 'u', title: 't', description: 'd' }, { fetch: f.fetch })).ok, false)
})

test('checkScript: single digits on screen are not treated as invented figures', () => {
  const raw = goodRaw()
  const segs = raw.segments as Record<string, unknown>[]
  segs[3] = { ...segs[3], visual: { kind: 'points', title: 'How it works', points: ['Step 1: direct investment', '2 sides gain'] } }
  const s = parseScript(raw, 'en')
  assert.ok(s)
  assert.deepEqual(checkScript(s, { text: storyText(content), content }), [])
})

test('buildScriptPrompt gives a counted length budget', () => {
  assert.match(buildScriptPrompt({ title: 't', text: 'x', categoryName: null }, 'hi').system, /1,800 to 2,400 Devanagari characters/)
  assert.match(buildScriptPrompt({ title: 't', text: 'x', categoryName: null }, 'en').system, /300 to 420 words/)
})

test('planShorts: uses the writer plan when it holds, otherwise groups segments under a minute', () => {
  const planned = parseScript(goodRaw({ shorts: [{ title: 'Why $250 billion?', segments: ['open', 'what'] }, { title: 'Who gains?', segments: ['proscons', 'close'] }, { title: 'bad', segments: ['what', 'context'] }] }), 'en')
  assert.ok(planned)
  assert.deepEqual(planShorts(planned).map((x) => x.title), ['Why $250 billion?', 'Who gains?'])
  const fallback = parseScript(goodRaw(), 'en')
  assert.ok(fallback)
  const groups = planShorts(fallback)
  assert.ok(groups.length >= 2 && groups.length <= 4)
  for (const g of groups) assert.ok(shortSeconds(g, fallback.spec.segments) <= SHORT_MAX_S)
  assert.equal(groups[0].segments[0], 'open')
})

test('shortSpec: only the chosen segments, voice from the first frame, the hook drawn over the start', () => {
  const s = parseScript(goodRaw(), 'en')
  assert.ok(s)
  const clip = shortSpec(s.spec, { title: 'Hook', segments: ['proscons', 'close'] })
  assert.deepEqual(clip.segments.map((x) => x.id), ['proscons', 'close'])
  assert.deepEqual(clip.hook, { text: 'Hook', seconds: 2.6 })
  assert.equal(shortSeconds({ title: 'Hook', segments: ['proscons', 'close'] }, s.spec.segments), clip.segments.reduce((a, x) => a + x.duration, 0))
})

test('appealScore: what viewers watch ranks above summit and treaty stories', () => {
  assert.ok(appealScore({ title: 'Yung DSA becomes youngest Bigg Boss 20 winner', categorySlug: 'entertainment' }) > 20)
  assert.ok(appealScore({ title: 'Mumbai traffic advisory for Fred Again concerts', categorySlug: 'india' }) > 0)
  assert.ok(appealScore({ title: "G20's Doral Declaration reflects India's priorities", categorySlug: 'world' }) < 0)
  assert.ok(appealScore({ title: 'Wholesale inflation eases to 11.92% in November', categorySlug: 'business' }) < 0)
})

test('pickNewsroomRows: an entertainment story beats a summit story of the same size and age', () => {
  const body = '<p>' + 'word '.repeat(600) + '</p>'
  const at = new Date(NOW.getTime() - 3 * 3_600_000)
  const rows = [
    { id: 1, slug: 'g20', title: 'G20 summit adopts declaration on energy', excerpt: null, content: body, isBreaking: false, isFeatured: false, publishedAt: at, categorySlug: 'world', categoryName: 'World' },
    { id: 2, slug: 'bb', title: 'Bigg Boss winner takes home Rs 50 lakh', excerpt: null, content: body, isBreaking: false, isFeatured: false, publishedAt: at, categorySlug: 'entertainment', categoryName: 'Entertainment' },
  ]
  assert.deepEqual(pickNewsroomRows(rows, [], NOW).map((r) => r.id), [2, 1])
})

test('brollTerms keeps plain English stock-footage terms and drops the rest', () => {
  assert.deepEqual(brollTerms(['Hacker typing keyboard', 'सरकारी दफ्तर', 'server room, data centre!', 'x', 'city traffic night']), ['hacker typing keyboard', 'server room data centre', 'city traffic night'])
  assert.equal(brollTerms('not a list'), undefined)
  assert.equal(brollTerms([]), undefined)
})

test('regionScore: Hindi slots put Uttar Pradesh first, then Uttarakhand and Punjab; English slots unchanged', () => {
  assert.ok(regionScore({ title: 'Lucknow metro gets new route' }, 'hi') > regionScore({ title: 'Dehradun gets new bus depot' }, 'hi'))
  assert.ok(regionScore({ title: 'लखनऊ में नई मेट्रो लाइन' }, 'hi') > 0)
  assert.ok(regionScore({ title: 'Punjab farmers get new canal' }, 'hi') > 0)
  assert.equal(regionScore({ title: 'Lucknow metro gets new route' }, 'en'), 0)
  assert.equal(regionScore({ title: 'Agrarian reforms in Kerala' }, 'hi'), 0) // "agra" only as a whole word
})

test('pickNewsroomRows: a Hindi slot ranks a UP story above an otherwise equal story; English keeps the old order', () => {
  const plain = row({ id: 10, slug: 'kerala', title: 'Kerala opens new water metro route', categorySlug: 'india', publishedAt: new Date('2026-12-20T03:00:00Z') })
  const up = row({ id: 11, slug: 'kanpur', title: 'Kanpur opens new water metro route', categorySlug: 'india', publishedAt: new Date('2026-12-20T02:00:00Z') })
  assert.deepEqual(pickNewsroomRows([plain, up], [], NOW, 3, 'hi').map((r) => r.id), [11, 10])
  assert.deepEqual(pickNewsroomRows([plain, up], [], NOW, 3, 'en').map((r) => r.id), [10, 11])
})
