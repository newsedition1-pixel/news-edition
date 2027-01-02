import test from 'node:test'
import assert from 'node:assert/strict'
import { istTime, alreadyPosted, captionFor, clipSlug, hookFor, listItems, looksThirdParty, marker, postedToday, readClip, score, splitQuote, unpostedFirst, ytDescription, ytTitle } from './pick.mjs'

const item = {
  id: 7,
  title: 'कांग्रेस से गठबंधन पर अखिलेश यादव का बड़ा बयान!',
  description: 'दिल्ली: सीट बंटवारे की बातचीत पर सपा अध्यक्ष अखिलेश यादव ने कहा... (बाइट - अखिलेश, सपा प्रमुख)',
  created_at: '2026-12-30T07:17:00Z',
  video: { watermark: 'https://d2lnbwhcsmj8tp.cloudfront.net/videos_watermark/30122026_ed_shorts_parliament_akhilesh_yadav.mp4' },
}

test('listItems finds the list in usual shapes', () => {
  assert.equal(listItems({ results: [1, 2] }).length, 2)
  assert.equal(listItems({ data: { results: [1] } }).length, 1)
  assert.equal(listItems({ hits: { hits: [{ _source: { a: 1 } }] } })[0].a, 1)
  assert.equal(listItems([1]).length, 1)
})

test('readClip takes the Hindi title, the time and the RAW file (guessed from the watermarked one)', () => {
  const c = readClip(item)
  assert.equal(c.title, 'कांग्रेस से गठबंधन पर अखिलेश यादव का बड़ा बयान!')
  assert.equal(c.name, '30122026_ed_shorts_parliament_akhilesh_yadav')
  assert.deepEqual(c.files, ['https://d2lnbwhcsmj8tp.cloudfront.net/videos/30122026_ed_shorts_parliament_akhilesh_yadav-raw.mp4', 'https://d2lnbwhcsmj8tp.cloudfront.net/videos/30122026_ed_shorts_parliament_akhilesh_yadav.mp4'])
  assert.equal(c.at, Date.parse('2026-12-30T07:17:00Z'))
  assert.equal(readClip({ title: 'English only title here', video: item.video }), null)
  assert.equal(readClip({ title: item.title, video: 'https://evil.example/x.mp4' }), null)
})

test('looksThirdParty catches "Source:" footage', () => {
  assert.equal(looksThirdParty('Source: Yogi Adityanath/YT'), true)
  assert.equal(looksThirdParty('सोर्स: एक्स'), true)
  assert.equal(looksThirdParty('बाइट - अखिलेश, सपा प्रमुख'), false)
})

test('score puts UP stories first, then newer', () => {
  const now = Date.parse('2026-12-30T08:00:00Z')
  const up = { title: 'लखनऊ में बड़ा फैसला', text: '', at: now - 3_600_000 }
  const other = { title: 'दिल्ली में ठंड', text: '', at: now - 60_000 }
  assert.ok(score(up, now) > score(other, now))
})

test('slug, marker, dedupe and daily count', () => {
  assert.equal(clipSlug('3012_Sunita%20Ahuja_REEL_NO_LOGO'), 'ians-3012-sunita-ahuja-reel-no-logo')
  assert.match(clipSlug('x'.repeat(200)), /^ians-x{64}$/)
  const now = Date.parse('2026-12-30T12:00:00Z')
  const uploads = [
    { snippet: { description: `a\n\n${marker('n1')}`, publishedAt: '2026-12-30T05:00:00Z' } },
    { snippet: { description: `${marker('n2')}`, publishedAt: '2026-12-29T10:00:00Z' } },
    { snippet: { description: 'other Short', publishedAt: '2026-12-30T06:00:00Z' } },
  ]
  assert.equal(postedToday(uploads, now), 1)
  assert.equal(alreadyPosted(uploads, 'n2'), true)
  assert.equal(alreadyPosted(uploads, 'n3'), false)
  assert.match(captionFor('लखनऊ में बड़ा फैसला'), /#UttarPradesh$/)
})

test('readClip reads the list answer as IANS sends it (paths in thumbnail and video_preview)', () => {
  const c = readClip({ id: 7, title: 'सीट बंटवारे पर अखिलेश यादव का बड़ा बयान, कांग्रेस से बातचीत जारी', description: 'x', thumbnail: 'videos_thumbnails/301226_ed_abt_akhilesh_on_seat_sharing_delhi.jpg', video_preview: 'https://d2lnbwhcsmj8tp.cloudfront.net/videos_watermark/301226_ed_abt_akhilesh_on_seat_sharing_delhi.mp4?x=1' })
  assert.equal(c.name, '301226_ed_abt_akhilesh_on_seat_sharing_delhi')
  assert.equal(c.files[0], 'https://d2lnbwhcsmj8tp.cloudfront.net/videos/301226_ed_abt_akhilesh_on_seat_sharing_delhi-raw.mp4')
  assert.equal(readClip({ title: 'सीट बंटवारे पर अखिलेश यादव का बड़ा बयान', thumbnail: 'videos_thumbnails/abc_name_here.jpg' }).name, 'abc_name_here')
})

test('istTime reads a zone-less IANS time as IST', () => {
  assert.equal(istTime('2026-12-30T18:00:00'), Date.parse('2026-12-30T12:30:00Z'))
  assert.equal(istTime('2026-12-30 18:00'), Date.parse('2026-12-30T12:30:00Z'))
  assert.equal(istTime('2026-12-30T18:00:00Z'), Date.parse('2026-12-30T18:00:00Z'))
  assert.equal(istTime('2026-12-30T18:00:00+05:30'), Date.parse('2026-12-30T12:30:00Z'))
})

test('alreadyPosted also matches a Short with the same title', () => {
  const uploads = [{ snippet: { title: 'सपा-कांग्रेस गठबंधन पर अखिलेश यादव बोले, बिना क्लाइमेक्स के ऐंड नहीं होता', description: 'x' } }]
  assert.equal(alreadyPosted(uploads, 'n9', 'सपा-कांग्रेस गठबंधन पर अखिलेश यादव बोले, बिना क्लाइमेक्स के ऐंड नहीं होता'), true)
  assert.equal(alreadyPosted(uploads, 'n9', 'योगी सरकार का नया फैसला, लखनऊ में बड़ी बैठक'), false)
})

test('statement headlines split into speaker and words', () => {
  assert.deepEqual(splitQuote('सपा-कांग्रेस गठबंधन पर अखिलेश यादव बोले, बिना क्लाइमेक्स के ऐंड नहीं होता'), { speaker: 'अखिलेश यादव', words: 'बिना क्लाइमेक्स के ऐंड नहीं होता' })
  assert.deepEqual(splitQuote('मायावती: जनता बदलाव चाहती है'), { speaker: 'मायावती', words: 'जनता बदलाव चाहती है' })
  assert.deepEqual(splitQuote('केशव मौर्य ने कहा, सपा का सफाया तय है।'), { speaker: 'केशव मौर्य', words: 'सपा का सफाया तय है' })
  assert.equal(splitQuote('लखनऊ में घने कोहरे से कई उड़ानें रद्द'), null)
  assert.equal(hookFor('लखनऊ में घने कोहरे से कई उड़ानें रद्द'), 'लखनऊ में घने कोहरे से कई उड़ानें रद्द')
})

test('title, description and caption follow the statement Shorts that did best', () => {
  const t = 'सपा-कांग्रेस गठबंधन पर अखिलेश यादव बोले, बिना क्लाइमेक्स के ऐंड नहीं होता'
  assert.equal(ytTitle(t), 'अखिलेश यादव: “बिना क्लाइमेक्स के ऐंड नहीं होता” #Shorts')
  assert.ok(ytTitle(`${'क'.repeat(30)} बोले, ${'ख '.repeat(80)}`).length <= 100)
  const d = ytDescription(t, 'clip1')
  assert.match(d, /^“बिना क्लाइमेक्स के ऐंड नहीं होता”\n— अखिलेश यादव/)
  assert.match(d, /सब्सक्राइब/)
  assert.match(d, /\n\nRef: [0-9a-f]{10}$/)
  assert.ok(!/IANS/i.test(d + ytTitle(t) + captionFor(t)))
  assert.match(captionFor(t), /सहमत हैं\? कमेंट में बताइए।/)
})

// ── breaking fast lane (30 Dec 2026) ──
import { breakingScore, breakingSetting, breakingSlug, isBreaking, sameCore, slugCore, startedRuns } from './pick.mjs'

const NOW = Date.parse('2026-12-30T10:00:00Z')
const clip = (title, minOld = 10, text = '') => ({ title, text, name: 'x', files: [], at: NOW - minOld * 60_000 })

test('breakingScore: accidents, deaths, attacks and arrests are breaking; a plain statement is not', () => {
  assert.equal(isBreaking(clip('लखनऊ में बड़ा हादसा, बस पलटने से 7 लोगों की मौत'), NOW), true)
  assert.equal(isBreaking(clip('जम्मू-कश्मीर में आतंकी हमला, दो जवान शहीद'), NOW), true)
  assert.equal(isBreaking(clip('ब्रेकिंग: दिल्ली में भूकंप के तेज झटके'), NOW), true)
  assert.equal(isBreaking(clip('आजम खान गिरफ्तार, रामपुर पुलिस ने हिरासत में लिया'), NOW), true)
  assert.equal(isBreaking(clip('सपा-कांग्रेस गठबंधन पर अखिलेश यादव बोले, भाजपा डरी हुई है'), NOW), false)
  assert.equal(isBreaking(clip('अखिलेश यादव का भाजपा पर हमला, कहा- जनता जवाब देगी'), NOW), false)
  assert.equal(isBreaking(clip('यूपी चुनाव में कांटे की टक्कर, सर्वे में बड़ा खुलासा'), NOW), false)
})

test('breakingScore: only fresh clips, never communal ones, never a clip with no time', () => {
  assert.equal(isBreaking(clip('लखनऊ में बड़ा हादसा, बस पलटने से 7 लोगों की मौत', 120), NOW), false)
  assert.match(breakingScore(clip('लखनऊ में बड़ा हादसा, 7 की मौत', 120), NOW).reasons[0], /120 min old/)
  assert.equal(isBreaking(clip('मस्जिद के पास पथराव के बाद हमला, कई घायल'), NOW), false)
  assert.equal(isBreaking(clip('शहर में दंगा, कर्फ्यू लगा'), NOW), false)
  assert.equal(breakingScore({ title: 'बड़ा हादसा, 9 की मौत', text: '', at: null }, NOW).score, 0)
  // Fresher scores higher.
  assert.ok(breakingScore(clip('दिल्ली में भीषण आग', 10), NOW).score > breakingScore(clip('दिल्ली में भीषण आग', 70), NOW).score)
})

test('breakingSetting reads a whole number in range, else the default', () => {
  assert.equal(breakingSetting('', 50, 20, 100), 50)
  assert.equal(breakingSetting('60', 50, 20, 100), 60)
  assert.equal(breakingSetting('5', 50, 20, 100), 50)
  assert.equal(breakingSetting('x', 4, 0, 8), 4)
})

test('breaking slug, slug core and the same clip in a run title', () => {
  const name = '30122026_ed_shorts_lucknow_bus_accident'
  assert.equal(breakingSlug(name), 'ians-brk-30122026-ed-shorts-lucknow-bus-accident')
  assert.equal(slugCore(breakingSlug(name)), slugCore(clipSlug(name)))
  const long = 'a'.repeat(80)
  assert.ok(breakingSlug(long).length <= 70)
  assert.ok(sameCore(slugCore(breakingSlug(long)), slugCore(clipSlug(long))))
  assert.equal(sameCore('short', 'short'), false)
})

test('startedRuns reads recent IANS Reel runs from their titles', () => {
  const runs = [
    { display_title: 'Reel post ians-brk-30122026-ed-shorts-lucknow-bus-accident', created_at: '2026-12-30T09:50:00Z', status: 'in_progress', conclusion: null },
    { display_title: 'Reel post ians-30122026-ed-shorts-akhilesh', created_at: '2026-12-30T05:00:00Z', status: 'completed', conclusion: 'success' },
    { display_title: 'Reel post ians-29122026-old', created_at: '2026-12-29T18:00:00Z', status: 'completed', conclusion: 'success' },
    { display_title: 'Reel post mumbai-rain-reel', created_at: '2026-12-30T09:00:00Z', status: 'completed', conclusion: 'success' },
    { display_title: 'Reel post', created_at: '2026-12-30T09:00:00Z', status: 'completed', conclusion: 'success' },
  ]
  const r = startedRuns(runs, NOW, 24)
  assert.equal(r.length, 3)
  assert.deepEqual(r.map((x) => [x.breaking, x.today, x.done]), [[true, true, false], [false, true, true], [false, false, true]])
  assert.equal(startedRuns(runs, NOW).length, 2) // 6 hours by default
})

test('a catch-up package run leaves the slot alone only when the slot run ended well or is still going', async () => {
  const { packageSlotTaken } = await import('./pick.mjs')
  const now = Date.parse('2026-12-31T06:15:30Z')
  const run = (id, title, min, status, conclusion) => ({ id, display_title: title, created_at: new Date(now - min * 60_000).toISOString(), status, conclusion })
  assert.equal(packageSlotTaken([run(1, 'IANS pair', 15, 'completed', 'success')], 'pair', now, '9'), true)
  assert.equal(packageSlotTaken([run(1, 'IANS pair', 15, 'completed', 'failure')], 'pair', now, '9'), false)
  assert.equal(packageSlotTaken([run(1, 'IANS pair', 15, 'in_progress', null)], 'pair', now, '9'), true)
  assert.equal(packageSlotTaken([run(1, 'IANS breaking', 15, 'completed', 'success')], 'pair', now, '9'), false)
  assert.equal(packageSlotTaken([run(1, 'IANS pair', 360, 'completed', 'success')], 'pair', now, '9'), false)
  assert.equal(packageSlotTaken([run(9, 'IANS pair', 0, 'in_progress', null)], 'pair', now, '9'), false)
  // The catch-up that waited an hour behind the slot's own run still sees it (2 Jan 2027), and still makes the package when that one was cut off.
  assert.equal(packageSlotTaken([run(9, 'IANS pair', 60, 'in_progress', null), run(1, 'IANS pair', 75, 'completed', 'success')], 'pair', now, '9'), true)
  assert.equal(packageSlotTaken([run(9, 'IANS pair', 60, 'in_progress', null), run(1, 'IANS pair', 75, 'completed', 'cancelled')], 'pair', now, '9'), false)
  // Asked for by hand later in the evening: a slot's run of an hour before does not stop it.
  assert.equal(packageSlotTaken([run(9, 'IANS pair', 0, 'in_progress', null), run(1, 'IANS pair', 75, 'completed', 'success')], 'pair', now, '9'), false)
})

test('packages wait in a queue of their own and have the time for both formats', async () => {
  const { readFileSync } = await import('node:fs')
  const yml = readFileSync(new URL('../../.github/workflows/ians-auto.yml', import.meta.url), 'utf8')
  assert.match(yml, /\(inputs\.mode == 'pair' \|\| inputs\.mode == 'roundup' \|\| inputs\.mode == 'haryana'\) && 'ians-package' \|\| 'ians-auto'/)
  assert.match(yml, /timeout-minutes: 90/)
})

test('unpostedFirst keeps already-posted clips but puts them last', () => {
  const clips = [{ n: 1, p: true }, { n: 2, p: false }, { n: 3, p: true }, { n: 4, p: false }]
  assert.deepEqual(unpostedFirst(clips, (c) => c.p).map((c) => c.n), [2, 4, 1, 3])
})

test('a clip of the night waits for the morning runs; an evening clip does not', async () => {
  const { freshEnough } = await import('./pick.mjs')
  const at = (t) => Date.parse(t)
  const night = at('2027-01-01T19:54:00Z') // 1:24 AM IST
  assert.equal(freshEnough(night, at('2027-01-02T01:30:00Z'), 240), true) // 7 AM
  assert.equal(freshEnough(night, at('2027-01-02T05:32:10Z'), 240), true) // the 11 AM run, as late as it really reads the list
  assert.equal(freshEnough(night, at('2027-01-02T06:30:00Z'), 240), false) // noon
  assert.equal(freshEnough(at('2027-01-01T17:00:00Z'), at('2027-01-02T01:30:00Z'), 240), false) // 10:30 PM: the 11 PM run saw it
  assert.equal(freshEnough(at('2027-01-02T08:00:00Z'), at('2027-01-02T11:30:00Z'), 240), true)
  assert.equal(freshEnough(at('2027-01-02T07:00:00Z'), at('2027-01-02T11:30:00Z'), 240), false)
  assert.equal(freshEnough(null, at('2027-01-02T01:30:00Z'), 240), true)
})

test('eight hours: an early clip lasts till early afternoon, a night clip still only till 11 AM, and newer clips go first', async () => {
  const { freshEnough, isRecent } = await import('./pick.mjs')
  const at = (t) => Date.parse(t)
  const early = at('2027-01-01T00:05:00Z') // 5:35 AM IST
  assert.equal(freshEnough(early, at('2027-01-01T07:30:00Z'), 480), true) // 1 PM
  assert.equal(freshEnough(early, at('2027-01-01T08:30:00Z'), 480), false) // 2 PM
  const night = at('2027-01-01T19:54:00Z') // 1:24 AM IST
  assert.equal(freshEnough(night, at('2027-01-02T05:32:00Z'), 480), true) // 11 AM
  assert.equal(freshEnough(night, at('2027-01-02T06:30:00Z'), 480), false) // noon: over ten hours old
  assert.equal(isRecent({ at: early }, at('2027-01-01T05:30:00Z')), true) // the night's clips keep their place until 11 AM
  assert.equal(isRecent({ at: early }, at('2027-01-01T06:30:00Z')), false)
  assert.equal(isRecent({ at: null }), true)
})

test('the agency file name says who speaks only in the form "full name on subject"', async () => {
  const { speakerHint } = await import('./pick.mjs')
  assert.equal(speakerHint('020127_ed_short_imran_masood_on_iran'), 'imran masood on iran')
  assert.equal(speakerHint('020126_ed_short_yasoob_abbas_on_pentagan-raw.mp4'), 'yasoob abbas on pentagan')
  assert.equal(speakerHint('020127_ed_short_kpmaurya_on_rahul-EDIT'), '') // one word is no full name
  assert.equal(speakerHint('020127_ed_short_saif_on_iran'), '')
  assert.equal(speakerHint('020127_ed_shorts_rohit_sharma_spotted'), '')
  assert.equal(speakerHint(undefined), '')
})

test('unreadable says how many list items cannot be used and how new they are', async () => {
  const { unreadable } = await import('./pick.mjs')
  const now = Date.parse('2027-01-02T04:30:00Z')
  const good = { title: 'लखनऊ में बड़ी बैठक हुई आज', video_preview: 'videos_watermark/020127_ed_short_x.mp4', created_at: '2027-01-02T04:00:00Z' }
  const english = { title: 'Lucknow meeting today', video_preview: 'videos_watermark/020127_ed_short_y.mp4', created_at: '2027-01-02T04:10:00Z' }
  assert.equal(unreadable([good], now), '')
  assert.equal(unreadable([good, english], now), '1 not usable (1 without a Hindi title), the newest 20 min old')
})

test('a single Reel keeps whom it is about in its title and its background in the posts', () => {
  const t = 'आजम खान पर अरविंद सिंह गोप: “ऐसे लोग सदियों में पैदा होते हैं”'
  assert.equal(ytTitle(t), `${t} #Shorts`)
  const why = 'आजम खान पर तंज के जवाब में सपा नेता ने पलटवार किया।'
  assert.ok(captionFor(t, why).startsWith(`${t}\n\n${why}\n\nआप इस बयान से सहमत हैं?`))
  assert.match(ytDescription(t, '020127_ed_short_x', '', why), new RegExp(`\n\n${why}\n\nइस बयान पर`))
  assert.ok(!captionFor(t).includes('undefined'))
})

test('a phrase is never the speaker: no name line under the quote', () => {
  for (const t of ['ईरान पर हमले पर: “अमेरिका की दादागिरी चल रही है”', 'हमले पर: “अमेरिका की दादागिरी चल रही है”', 'ईरान को लेकर: अमेरिका की दादागिरी चल रही है', '“अमेरिका की दादागिरी चल रही है”, ईरान पर हमले पर बयान']) {
    assert.equal(splitQuote(t), null, t)
    assert.ok(!/^— /m.test(ytDescription(t, 'x')), t)
  }
  assert.equal(splitQuote('ईरान पर इमरान मसूद: “अमेरिका की दादागिरी चल रही है”').speaker, 'इमरान मसूद')
  assert.match(ytDescription('इमरान मसूद: “अमेरिका की दादागिरी चल रही है”', 'x'), /\n— इमरान मसूद\n/)
})
