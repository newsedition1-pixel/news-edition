import { test } from 'node:test'
import assert from 'node:assert/strict'
import { commentFacebook, configuredChannels, linkedInText, loadChannelConfig, sendFacebookText, sendLinkedIn, sendTelegram, sendTelegramMedia, type FetchFn } from './channels'
import { X_LINK_DAILY_CAP_DEFAULT, planEveryArticle, xArticlesOn, xLinkCap, type XPlan } from './xplan'
import { matchMirrorForArticle, mirrorAlertText, type AlertRecord } from './xalert'

/** A fake network: answers in order and remembers every call. */
function fake(answers: { status?: number; body?: unknown; headers?: Record<string, string>; raw?: string }[]) {
  const calls: { url: string; init?: RequestInit }[] = []
  let i = 0
  const fetch: FetchFn = async (url, init) => {
    calls.push({ url, init })
    const a = answers[Math.min(i++, answers.length - 1)]
    return new Response(a.raw ?? JSON.stringify(a.body ?? {}), { status: a.status ?? 200, headers: a.headers ?? {} })
  }
  return { fetch, calls, sleep: async () => undefined }
}

test('LinkedIn is set up only with a token; the company id defaults to the NewsEdition Page', () => {
  assert.equal(loadChannelConfig({ LINKEDIN_ACCESS_TOKEN: 't' }).linkedin?.orgId, '133374707')
  assert.equal(loadChannelConfig({}).linkedin, undefined)
  assert.equal(loadChannelConfig({ LINKEDIN_ACCESS_TOKEN: 't', LINKEDIN_ORG_ID: 'abc' }).linkedin, undefined)
  const cfg = loadChannelConfig({ LINKEDIN_ACCESS_TOKEN: 't', LINKEDIN_ORG_ID: '133374707' })
  assert.deepEqual(cfg.linkedin, { orgId: '133374707', token: 't', version: '202510' })
  assert.equal(loadChannelConfig({ LINKEDIN_ACCESS_TOKEN: 't', LINKEDIN_ORG_ID: '1', LINKEDIN_API_VERSION: '202601' }).linkedin?.version, '202601')
  assert.deepEqual(configuredChannels(cfg), ['linkedin'])
})

test('LinkedIn text escapes the reserved characters and stays within 3,000', () => {
  assert.equal(linkedInText('PM (India) #News @ 10'), 'PM \\(India\\) \\#News \\@ 10')
  assert.equal(Array.from(linkedInText('क'.repeat(4000))).length, 3000)
})

test('LinkedIn article post: cover uploaded as thumbnail, posted as the company Page', async () => {
  const net = fake([
    { body: {}, headers: { 'content-type': 'image/jpeg' }, raw: 'img' }, // download of the cover
    { body: { value: { uploadUrl: 'https://upload.example/1', image: 'urn:li:image:9' } } },
    { status: 201, raw: '' }, // PUT of the bytes
    { status: 201, raw: '', headers: { 'x-restli-id': 'urn:li:share:77' } },
  ])
  const cfg = loadChannelConfig({ LINKEDIN_ACCESS_TOKEN: 'tok', LINKEDIN_ORG_ID: '133374707' })
  const r = await sendLinkedIn(cfg, { text: 'Headline (news)', link: 'https://newsedition.in/article/x', title: 'Headline', imageUrl: 'https://cdn.example/c.jpg' }, net)
  assert.deepEqual(r, { ok: true, ref: 'urn:li:share:77' })
  const post = JSON.parse(String(net.calls[3].init?.body))
  assert.equal(post.author, 'urn:li:organization:133374707')
  assert.equal(post.commentary, 'Headline \\(news\\)')
  assert.deepEqual(post.content.article, { source: 'https://newsedition.in/article/x', title: 'Headline', thumbnail: 'urn:li:image:9' })
  assert.equal((net.calls[3].init?.headers as Record<string, string>)['LinkedIn-Version'], '202510')
})

test('LinkedIn: an expired token is said plainly', async () => {
  const net = fake([{ status: 401, body: { message: 'Invalid access token' } }])
  const cfg = loadChannelConfig({ LINKEDIN_ACCESS_TOKEN: 'tok', LINKEDIN_ORG_ID: '1' })
  const r = await sendLinkedIn(cfg, { text: 'Breaking: x' }, net)
  assert.equal(r.ok, false)
  assert.match(r.error ?? '', /token is invalid or expired/)
})

test('Telegram: an article replies under the breaking alert of its story; an alert goes as plain text', async () => {
  const net = fake([{ body: { ok: true, result: { message_id: 5 } } }])
  const cfg = { token: 'T', chatId: '@newsedition' }
  await sendTelegram(cfg, { text: 'a', hashtags: [], link: null, imageUrl: null }, net, { replyTo: '41' })
  const body = JSON.parse(String(net.calls[0].init?.body))
  assert.deepEqual(body.reply_parameters, { message_id: 41, allow_sending_without_reply: true })
  assert.equal(body.parse_mode, 'HTML')
  await sendTelegram(cfg, { text: 'Breaking: <x>', hashtags: [], link: null, imageUrl: null }, net, { html: false })
  assert.equal(JSON.parse(String(net.calls[1].init?.body)).parse_mode, undefined)
})

test('Telegram video: by URL first, uploaded when Telegram refuses the URL', async () => {
  const net = fake([
    { status: 400, body: { ok: false, description: 'Bad Request: file is too big' } },
    { raw: 'mp4bytes', headers: { 'content-type': 'video/mp4' } },
    { body: { ok: true, result: { message_id: 9 } } },
  ])
  const r = await sendTelegramMedia({ token: 'T', chatId: '@c' }, { kind: 'video', url: 'https://x.public.blob.vercel-storage.com/quotes/a.mp4', caption: 'c' }, net)
  assert.equal(r.ok, true)
  assert.equal(r.ref, '9')
  assert.ok(net.calls[2].init?.body instanceof FormData)
})

test('Facebook: a breaking alert is a plain text post; a link goes under a post as a comment', async () => {
  const net = fake([{ body: { id: '577_1' } }, { body: { id: 'c1' } }])
  const cfg = loadChannelConfig({ META_PAGE_ACCESS_TOKEN: 't', FACEBOOK_PAGE_ID: '577' })
  assert.deepEqual(await sendFacebookText(cfg, 'Breaking: x', net), { ok: true, ref: '577_1' })
  assert.match(net.calls[0].url, /577\/feed$/)
  assert.deepEqual(await commentFacebook(cfg, '577_1', 'Full story: https://newsedition.in/a', net), { ok: true, ref: 'c1' })
  assert.match(net.calls[1].url, /577_1\/comments$/)
  assert.equal((await commentFacebook(cfg, '../me', 'x', net)).ok, false)
})

const skipNotBreaking: XPlan = { format: 'skip', link: false, image: false, reason: 'not breaking news: X posts breaking news only' }
const day = { posts: 3, links: 0, polls: 0, videos: 0 } as never

test('every article on X: not breaking -> a picture post with the article link; breaking and other skips unchanged', () => {
  assert.deepEqual(planEveryArticle(skipNotBreaking, { on: true, today: day, dailyCap: 40, hasImage: true }), {
    format: 'post', link: true, image: true, reason: 'every article: an ordinary post, with the article link',
  })
  assert.equal(planEveryArticle(skipNotBreaking, { on: false, today: day, dailyCap: 40, hasImage: true }), skipNotBreaking)
  assert.equal(planEveryArticle(skipNotBreaking, { on: true, today: { posts: 40 } as never, dailyCap: 40, hasImage: true }).format, 'skip')
  const breaking: XPlan = { format: 'post', link: true, image: true, reason: 'breaking news' }
  assert.equal(planEveryArticle(breaking, { on: true, today: day, dailyCap: 40, hasImage: true }), breaking)
  const capped: XPlan = { format: 'skip', link: false, image: false, reason: 'daily limit of 40 X posts reached' }
  assert.equal(planEveryArticle(capped, { on: true, today: day, dailyCap: 40, hasImage: true }), capped)
  assert.equal(xArticlesOn(undefined), true)
  assert.equal(xArticlesOn('OFF'), false)
})

test('24 Dec 2026: the article link follows X_LINK_MODE and the link budget, not a 5-a-day limit', () => {
  const base = { on: true, dailyCap: 40, hasImage: true }
  // 30 links already today: still a link under the default budget (it used to stop after 5)
  assert.equal(planEveryArticle(skipNotBreaking, { ...base, today: { posts: 31, links: 30 } as never }).link, true)
  // X_LINK_MODE=never: a picture post without the link
  const never = planEveryArticle(skipNotBreaking, { ...base, today: day, linkMode: 'never' })
  assert.deepEqual({ format: never.format, link: never.link, reason: never.reason }, { format: 'post', link: false, reason: 'every article: an ordinary post, without the link' })
  // a lowered budget (X_LINK_DAILY_CAP=5) is used up: the post still goes, without the link
  assert.equal(planEveryArticle(skipNotBreaking, { ...base, today: { posts: 8, links: 5 } as never, linkCap: 5 }).link, false)
  assert.equal(planEveryArticle(skipNotBreaking, { ...base, today: { posts: 8, links: 4 } as never, linkCap: 5 }).link, true)
  // X_LINK_MODE=top and always both mean "with the link" here: `top` only ranked growth-mode stories
  assert.equal(planEveryArticle(skipNotBreaking, { ...base, today: day, linkMode: 'top' }).link, true)
  assert.equal(planEveryArticle(skipNotBreaking, { ...base, today: day, linkMode: 'always' }).link, true)
})

test('xLinkCap: default lets every post carry a link, a number lowers it, junk is ignored', () => {
  assert.equal(xLinkCap(undefined), X_LINK_DAILY_CAP_DEFAULT)
  assert.equal(xLinkCap(''), X_LINK_DAILY_CAP_DEFAULT)
  assert.equal(xLinkCap('abc'), X_LINK_DAILY_CAP_DEFAULT)
  assert.equal(xLinkCap('-3'), X_LINK_DAILY_CAP_DEFAULT)
  assert.equal(xLinkCap('0'), 0)
  assert.equal(xLinkCap(' 8 '), 8)
  assert.equal(xLinkCap('500'), X_LINK_DAILY_CAP_DEFAULT)
})

test('mirrored alert: found for the same story within the window, once', () => {
  const now = new Date('2026-12-23T12:00:00Z')
  const rec = (over: Partial<AlertRecord>): AlertRecord => ({
    at: '2026-12-23T11:30:00Z', dry: false, status: 'sent', titles: ['Earthquake of 6.1 magnitude hits Assam, tremors felt in Guwahati'], mirrors: { telegram: '41', facebook: '577_1' }, ...over,
  })
  const article = { title: 'Earthquake of magnitude 6.1 jolts Assam; tremors in Guwahati', excerpt: null, tags: [] }
  assert.equal(matchMirrorForArticle([{ key: 'a', rec: rec({}) }], article, now)?.key, 'a')
  assert.equal(matchMirrorForArticle([{ key: 'a', rec: rec({ mirrorsLinkedAt: '2026-12-23T11:40:00Z' }) }], article, now), null)
  assert.equal(matchMirrorForArticle([{ key: 'a', rec: rec({ mirrors: {} }) }], article, now), null)
  assert.equal(matchMirrorForArticle([{ key: 'a', rec: rec({ dry: true }) }], article, now), null)
  assert.equal(matchMirrorForArticle([{ key: 'a', rec: rec({}) }], { title: 'Budget session begins', excerpt: null, tags: [] }, now), null)
})

test('mirror text says breaking in the alert language', () => {
  assert.equal(mirrorAlertText(' Quake hits Assam #Assam '), 'Breaking: Quake hits Assam #Assam')
  assert.equal(mirrorAlertText('यूपी में ...', 'hi'), 'ब्रेकिंग: यूपी में ...')
})
