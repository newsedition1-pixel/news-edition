#!/usr/bin/env node
/**
 * IANS news packages (ians-auto.yml; 30 Dec 2026 growth plan, owner "haan krdo"): one vertical short of at most about 58 s made
 * only of IANS's own clips and NewsEdition graphics, posted like a Reel (YouTube Short, Instagram, Facebook, X).
 *
 *   node ians/package.mjs pair      late morning and early evening: 2-3 clips of one story with different speakers ("आमने-सामने")
 *   node ians/package.mjs roundup   9:30 PM IST: the day's 4 biggest UP clips ("आज UP में क्या हुआ")
 *
 * The site's /api/reel-post/ians-plan chooses the clips from the list and writes the hook and the closing question (checked:
 * no claims of our own, no agency name). Every clip passes the same checks as a single Reel: IANS's own footage only (no
 * "Source: …", by text and by OCR of its frames), at most 140 s. A pair prefers clips not posted yet; its YouTube description
 * carries each clip's Ref line, so a clip used in a pair is not posted again on its own (one statement, one format).
 * IANS_AUTO=on posts; dry only writes the plan into the run summary. IANS_PACKAGES=off stops packages.
 *
 * Voice-over (owner 31 Dec 2026, the 29 Dec Sheikh Hasina Short's format, no anchor): the plan's fact-checked "intro" is read by
 * the Hindi narrator (ElevenLabs, Mitali) over IANS's own pictures before the first clip, each "link" before its clip, "इस पर
 * लोगों का क्या कहना है, सुनिए।" before a public-reaction clip, and the sign-off after the last one. The speakers' bytes play
 * with their own voice. A line that fails is left out. IANS_VOICEOVER=off turns the narration off (the sign-off stays).
 */
import { execFileSync, spawnSync } from 'node:child_process'
import { appendFileSync, copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { accessToken, latestUploads, youtubeConfigured } from '../pipeline/youtube.mjs'
import { site } from '../pipeline/site.mjs'
import { MEND_AND_LOOK, mendCaptions, QUALITY_EXIT, quietPoints, WHOLE_CHECK } from '../pipeline/quality.mjs'
import { alreadyPosted, unpostedFirst, looksThirdParty, marker, packageSlotTaken, readClip, score, splitQuote } from './pick.mjs'
import { fileOk, inspect, listShorts, setLog, signIn } from './wire.mjs'
import { fetchRetry, netCause } from '../pipeline/netretry.mjs'
import { pickReaction } from './reaction.mjs'
import { openingStretches, speakerOf } from './opening.mjs'
import { spoiledClips } from './spoiled.mjs'
import { hookOf, kindOfClip, takeCaptions, takeEdges } from './take.mjs'
import { anchorParts, signoffVoice, speak } from './anchor.mjs'

const env = (k) => (process.env[k] ?? '').trim()
const KIND = process.argv[2] === 'roundup' ? 'roundup' : 'pair'
const MODE = env('IANS_AUTO')
const lines = []
const log = (s) => { console.log(s); lines.push(s) }
setLog(log)
const summary = () => { if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `### IANS package: ${KIND} (${MODE || 'off'})\n\n${lines.map((l) => `- ${l}`).join('\n')}\n`) }
const istDay = () => new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 10)
const pkgLine = () => `Pkg: ${istDay()}-${KIND}-${new Date(Date.now() + 330 * 60_000).getUTCHours()}`

/** Versions of one slot's package before the 3D package takes its place. */
const TRIES = 3
/** The longest part of one clip, by the number of clips: with the narration the package stays near 75 seconds and nothing is cut short. */
const TAKE_SECONDS = { 2: 24, 3: 16, 4: 12 }
/** Desks of the quality check asked for this slot's IANS versions, mended ones included; at most four whole checks, as before 2 Jan 2027. */
const SLOT_DESKS = 4 * WHOLE_CHECK
let desks = 0
const REACTION_LINE = 'इस पर लोगों का क्या कहना है, सुनिए।'
const UP = /(उत्तर प्रदेश|यूपी|लखनऊ|अयोध्या|योगी|अखिलेश|सपा|मायावती|बसपा|आजम|केशव|राजभर|वाराणसी|प्रयागराज|कानपुर|मेरठ|गोरखपुर)/

/** Recent ians-auto.yml runs (titles "IANS <mode>"). Never fails the run: with no list, the package is made as usual. */
async function recentPackageRuns() {
  try {
    const res = await fetchRetry(`https://api.github.com/repos/${process.env.GITHUB_REPOSITORY}/actions/workflows/ians-auto.yml/runs?per_page=20`, {
      headers: { Authorization: `Bearer ${process.env.GITHUB_TOKEN}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' },
      timeoutMs: 20_000,
    })
    if (!res.ok) { log(`earlier runs not read (${res.status})`); return [] }
    return (await res.json()).workflow_runs ?? []
  } catch (e) { log(`earlier runs not read (${String(e.message ?? e).slice(0, 80)})`); return [] }
}

async function main() {
  if (MODE !== 'on' && MODE !== 'dry') return log('off (repository variable IANS_AUTO is not "on" or "dry")')
  if (env('IANS_PACKAGES') === 'off') return log('off (repository variable IANS_PACKAGES is "off")')
  // Catch-up run 15 minutes after the slot (31 Dec 2026): nothing to do when the slot's own run ended well or is still going.
  if (packageSlotTaken(await recentPackageRuns(), KIND, Date.now(), process.env.GITHUB_RUN_ID)) return log('this slot\'s package run already ran (catch-up not needed)')
  let ytToken = null
  if (youtubeConfigured()) ytToken = await accessToken()
  else ytToken = (await site('/api/newsroom/youtube-token')).token ?? null
  if (!ytToken) throw new Error('YouTube is not reachable, needed to know what is already posted')
  const uploads = await latestUploads(ytToken, 50)
  if (uploads.some((u) => String(u?.snippet?.description ?? '').includes(pkgLine()))) return log('this slot\'s package is already posted')

  const items = await listShorts(await signIn())
  const now = Date.now()
  const maxAge = (KIND === 'pair' ? 6 : 16) * 3_600_000
  let clips = items.map(readClip).filter(Boolean)
    .filter((c) => !c.at || now - c.at <= maxAge)
    .filter((c) => !looksThirdParty(`${c.title}\n${c.text}`))
  const all = [...clips].sort((a, b) => score(b, now) - score(a, now)).slice(0, 20)
  if (KIND !== 'pair') clips = clips.filter((c) => UP.test(`${c.title}\n${c.text}`))
  clips = clips.sort((a, b) => score(b, now) - score(a, now))
  // A clip already posted as a single statement Reel may still go into a package (31 Dec 2026: the hourly Reels had used up all
  // but 2 of the fresh clips by 5:30 PM, so no package was made); the package adds the narrator, so it is a new video. Clips
  // not yet on YouTube come first.
  if (KIND === 'pair') clips = unpostedFirst(clips, (c) => alreadyPosted(uploads, c.name, c.title))
  clips = clips.slice(0, 20)
  log(`candidate clips: ${clips.length} (${clips.filter((c) => alreadyPosted(uploads, c.name, c.title)).length} already posted as single Reels)`)

  // Made, checked, and made again when it is not good enough (owner 1 Jan 2027: "dubara accha banake auto upload kroge"): the
  // quality gate runs inside reel-post.mjs on the finished file; its reasons go to the planner, and stories that do not belong
  // are left out of the next try. At most three versions; then the slot's package is a 3D one, which passes the same gate.
  const left = new Set()
  let note = ''
  let why = ''
  for (let attempt = 1; attempt <= TRIES; attempt++) {
    const free = (list) => list.filter((c) => !left.has(c.name))
    const r = await makePackage({ clips: free(clips), all: free(all), items, uploads, now, maxAge, note, attempt, left })
    if (r.done) return
    why = r.skip ?? r.reasons.join('; ')
    if (r.skip) { log(r.skip); break }
    if (desks + WHOLE_CHECK > SLOT_DESKS) { log(`no other version: ${desks} of ${SLOT_DESKS} desks asked`); break }
    for (const c of r.drop) left.add(c.name)
    note = r.reasons.join('; ').slice(0, 500)
    log(`version ${attempt} did not pass the quality check: ${note}`)
  }
  if (MODE === 'on') await start3dPackage(why)
}

/**
 * No IANS package good enough for this slot: the 3D package takes it (owner 1 Jan 2027: "visual nhi mil rhe hai to 3D ka bhi use kr
 * sakte ho"). newsroom.yml makes it from one of the site's own stories; it is checked by the same gate before it is posted.
 */
async function start3dPackage(why) {
  if (env('IANS_3D_FALLBACK') === 'off') return log('no 3D package in its place (repository variable IANS_3D_FALLBACK is "off")')
  try {
    const res = await fetch(`https://api.github.com/repos/${process.env.GITHUB_REPOSITORY}/actions/workflows/newsroom.yml/dispatches`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${process.env.GITHUB_TOKEN}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', 'Content-Type': 'application/json' },
      body: JSON.stringify({ ref: 'master', inputs: { lang: 'hi', test: 'false', scheduled: 'true', instead: 'true' } }),
      signal: AbortSignal.timeout(20_000),
    })
    log(res.ok ? `3D package started in its place (${why.slice(0, 120)})` : `3D package not started (${res.status})`)
  } catch (e) { log(`3D package not started (${String(e.message ?? e).slice(0, 100)})`) }
}

/** One version of the package: { done: true } when posted (or nothing more is to be done), { skip } when none can be made, or
 * { reasons, drop } when the finished video did not pass the quality check. */
async function makePackage({ clips, all, items, uploads, now, maxAge, note, attempt, left }) {
  const askPlan = (kind, list) => site('/api/reel-post/ians-plan', { method: 'POST', body: JSON.stringify({ kind, note, clips: list.map((c, i) => ({ id: String(i), title: c.title, text: c.text.slice(0, 300) })) }) })
  let r = clips.length >= (KIND === 'pair' ? 2 : 3) ? await askPlan(KIND, clips) : { why: 'no-group', skip: 'too few fresh clips' }
  let shape = KIND
  // No two clips on the same story with different speakers (or, at night, fewer than 3 stories of Uttar Pradesh): the slot becomes
  // a "बड़ी खबरें" package of the 3 or 4 biggest stories instead, the narrator linking them (owner 31 Dec 2026, "Wajah dhundho").
  if (!r.plan && (r.why === 'no-group' || r.why === 'too-few-clips-chosen') && all.length >= 3) {
    log(`${KIND === 'pair' ? 'no two clips on the same story' : 'fewer than 3 UP stories'}: making a top-stories package instead`)
    clips = all
    r = await askPlan('top', clips)
    shape = 'top'
  }
  if (!r.plan) return { skip: `no package: ${r.skip ?? 'no plan'}${r.why ? ` (${r.why})` : ''}` }
  const chosen = r.plan.ids.map((id) => clips[Number(id)]).filter(Boolean)
  log(`plan: "${r.plan.hook}" | ${chosen.map((c) => c.title).join(' || ')} | "${r.plan.outro}"`)
  // Public reaction (owner 31 Dec 2026): ordinary people's views on the same story, before the last clip, when IANS has one.
  if (shape === 'pair' && chosen.length < 4) {
    const pool = items.map(readClip).filter(Boolean).filter((c) => !c.at || now - c.at <= maxAge).filter((c) => !looksThirdParty(`${c.title}\n${c.text}`)).filter((c) => !alreadyPosted(uploads, c.name, c.title))
    const voxpop = pickReaction(pool, chosen, left)
    if (voxpop) { voxpop.reaction = true; chosen.splice(Math.max(1, chosen.length - 1), 0, voxpop); log(`public reaction: ${voxpop.title}`) }
    else log('public reaction: none on this story')
  }

  mkdirSync('out', { recursive: true })
  const parts = []
  const unfit = [] // clips with nothing to use: not chosen again in the next version
  for (const [i, c] of chosen.entries()) {
    let file = null
    for (const u of c.files) if (await fileOk(u).catch(() => false)) { file = u; break }
    if (!file) { unfit.push(c); log(`skip (no RAW file): ${c.title}`); continue }
    const path = `out/pkg-clip${i}.mp4`
    const res = await fetch(file, { signal: AbortSignal.timeout(180_000) })
    writeFileSync(path, Buffer.from(await res.arrayBuffer()))
    const { dur, ocr } = inspect(path)
    if (!(dur >= 3 && dur <= 140)) { unfit.push(c); log(`skip (${dur.toFixed(0)} s): ${c.title}`); continue }
    if (looksThirdParty(ocr)) { unfit.push(c); log(`skip (other channel's footage, "Source" on screen): ${c.title}`); continue }
    const q = splitQuote(c.title)
    let headline = c.reaction ? `जनता की राय: ${q ? q.words : c.title}` : q ? `${q.speaker}: “${q.words}”` : c.title
    const caps = `out/pkg-clip${i}-captions.json`
    spawnSync('node', ['ians/captions.mjs', path, caps, headline], { stdio: 'inherit' })
    // The part of the clip that is one complete statement, with a headline from the words really said (owner 1 Jan 2027: no clip
    // cut off in the middle of a sentence, no quote that nobody speaks). A clip with speech but no such part is left out.
    const heard = JSON.parse(readFileSync(`${caps}.all`, 'utf8'))
    const most = TAKE_SECONDS[Math.min(4, chosen.length)] ?? 24
    const kind = kindOfClip(heard, dur)
    if (kind === 'unheard') { unfit.push(c); log(`skip (its words could not be heard, so nobody knows where to cut it): ${c.title}`); continue }
    if (kind === 'scenes' && q && !c.reaction) { unfit.push(c); log(`skip (a quote in the headline, but nobody speaks): ${c.title}`); continue }
    const quietest = quietPoints(path)
    let cutAt = { start: 0, end: dur }
    if (kind === 'speech') {
      const t = await site('/api/reel-post/ians-take', { method: 'POST', body: JSON.stringify({ title: c.title, text: c.text.slice(0, 700), segments: heard, maxSeconds: most }) })
      if (!t.take) { unfit.push(c); log(`skip (${t.why ?? 'no answer'}): ${c.title}`); continue }
      cutAt = takeEdges(t.take, quietest, dur)
      writeFileSync(caps, JSON.stringify(takeCaptions(t.take, heard, cutAt)))
      if (!c.reaction) headline = t.take.headline
    } else {
      // Scenes without speech: their first part, no longer than a statement would be, and no captions.
      if (dur > most) cutAt.end = quietest(most - 2, most) ?? most
      writeFileSync(caps, '[]')
    }
    if (cutAt.start > 0 || cutAt.end < dur) {
      const cut = `out/pkg-take${i}.mp4`
      const long = cutAt.end - cutAt.start
      // A soft edge instead of extra sound: a tenth of a second more would bring in the next word.
      execFileSync('ffmpeg', ['-v', 'error', '-y', '-ss', cutAt.start.toFixed(2), '-t', long.toFixed(2), '-i', path, '-af', `afade=t=in:d=0.05,afade=t=out:st=${Math.max(0, long - 0.08).toFixed(2)}:d=0.08`, '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '17', '-c:a', 'aac', '-b:a', '160k', '-ar', '44100', cut])
      copyFileSync(cut, path)
    }
    log(`clip ${i + 1} (${kind}): ${cutAt.start.toFixed(1)} to ${cutAt.end.toFixed(1)} s of ${dur.toFixed(0)} s, "${headline}"`)
    if (env('IANS_CAPTIONS') === 'off') writeFileSync(caps, '[]')
    // The narrator's line before this clip: the plan's link for it, or the public-reaction line.
    const ci = r.plan.ids.indexOf(String(clips.indexOf(c)))
    const say = c.reaction ? REACTION_LINE : ci > 0 ? (r.plan.links?.[ci - 1] ?? '') : ''
    parts.push({ file: path, headline, captions: caps, name: c.name, title: c.title, say, clip: c })
  }
  // Another choice of clips, where there is one (before 1 Jan 2027 the slot was given up here).
  if (parts.length < 2) return attempt < TRIES && clips.length - unfit.length >= 2 ? { reasons: ['fewer than 2 of the chosen clips had a complete statement or usable scenes'], drop: unfit } : { skip: 'fewer than 2 clips passed the checks: no package' }
  if (MODE === 'dry') { log(`would post (dry run): ${parts.length} clips`); return { done: true } }

  // The walking anchor (owner 31 Dec 2026): intro and the hook before the clips; none if it fails. The sign-off is a voice-over
  // on the last clip's pictures, after the last statement (owner: "Anchor ka sign off Rhne do sirf visual chalte rhe and voice over sign off krde").
  const anchor = await anchorParts(r.plan.hook, KIND)
  const signoff = await signoffVoice()
  // The narrator's lines (ElevenLabs only, a few hundred characters a package, inside the plan's monthly characters).
  let introVoice = ''
  if (env('IANS_VOICEOVER') !== 'off' && env('ELEVENLABS_API_KEY')) {
    const voiced = async (text, file) => {
      if (!text) return ''
      try { await speak(text, file); return existsSync(file) ? file : '' } catch (e) { log(`voice-over line left out (${String(e.message).slice(0, 80)})`); return '' }
    }
    introVoice = await voiced(r.plan.intro, 'out/vo-intro.mp3')
    for (const [i, p] of parts.entries()) {
      p.voice = i > 0 ? await voiced(p.say, `out/vo-link${i}.mp3`) : ''
      p.voice_text = p.voice ? p.say : ''
    }
    log(`voice-over: intro ${introVoice ? 'yes' : 'no'}, links ${parts.filter((p) => p.voice).length}`)
  }
  const finish = (hook, title, repairs, carry = '') => {
    writeFileSync('out/pkg-plan.json', JSON.stringify({ kind: shape, hook, outro: r.plan.outro, clips: parts.map(({ clip: _c, ...p }) => p), anchor_before: anchor?.before ?? [], anchor_after: anchor?.after ?? [], signoff_voice: signoff ?? '', intro_voice: introVoice, intro_text: introVoice ? r.plan.intro : '', opening: introVoice ? openingStretches(r.plan.intro, parts.map((p) => speakerOf(p.headline))) : [] }))
    execFileSync('python3', ['ians/ians_package.py', 'out/pkg-plan.json', 'out/reel.mp4'], { stdio: 'inherit' })

    const said = parts.map((p) => `• ${p.headline}`).join('\n')
    const description = `${hook}\n\n${said}\n\n${r.plan.outro} कमेंट में बताइए और रोज़ की ताज़ा खबरों के लिए News Edition को सब्सक्राइब करें।\n\nताज़ा खबरें: newsedition.in\n\n#NewsEdition #HindiNews #UttarPradesh #UPPolitics #Shorts\n\n${pkgLine()}\n${parts.map((p) => marker(p.name)).join('\n')}`
    const caption = `${hook}\n\n${said}\n\n${r.plan.outro} कमेंट में बताइए।\n\n#NewsEdition #HindiNews #UttarPradesh`
    const slug = `ians-pkg-${istDay()}-${KIND}-${new Date(Date.now() + 330 * 60_000).getUTCHours()}`
    // What the check compares the video with: each story's headline, the narrator's line for it and the agency's own text.
    const meta = {
      kind: 'package',
      repairs, carry,
      attempt,
      subject: shape === 'roundup' ? 'आज UP में क्या हुआ: सिर्फ़ उत्तर प्रदेश की ख़बरें' : shape === 'top' ? 'आज की बड़ी ख़बरें' : `${hook} (एक ही ख़बर पर अलग-अलग पक्ष)`,
      script: parts.map((p, i) => ({ headline: p.headline, narration: i === 0 ? (introVoice ? r.plan.intro : '') : p.voice_text ?? '' })),
      source: parts.map((p, i) => `${i + 1}. ${p.clip.title}: ${p.clip.text.slice(0, 700)}`).join('\n'),
    }
    const post = spawnSync('node', ['pipeline/reel-post.mjs'], {
      stdio: 'inherit',
      env: { ...process.env, REEL_SLUG: slug, REEL_FILE: '', REEL_LOCAL: 'out/reel.mp4', REEL_TITLE: `${title} #Shorts`.slice(0, 100), REEL_DESCRIPTION: description.slice(0, 4900), REEL_CAPTION: caption.slice(0, 2000), REEL_PUBLISH_AT: '', REEL_YOUTUBE: 'true', REEL_X: '1', REEL_TEST: '', REEL_META: JSON.stringify(meta),
        // IANS footage with a generic AI narrator: not declared "altered or synthetic"; with an AI anchor it is (owner 1 Jan 2027).
        REEL_SYNTHETIC: anchor?.before?.length || anchor?.after?.length ? 'true' : 'false' },
    })
    return { post, title }
  }
  const prefix = shape === 'roundup' ? 'आज UP में क्या हुआ: ' : shape === 'top' ? 'बड़ी खबरें: ' : ''
  let hook = r.plan.hook
  const offer = (list) => (desks + MEND_AND_LOOK <= SLOT_DESKS ? list : [])
  let repairs = offer(['title', 'captions'])
  let { post, title } = finish(hook, `${prefix}${hook.replace(/[?？]\s*$/, '')}?`, repairs)
  // What can be mended in this very package is mended, and the desks concerned look again (2 Jan 2027; before, every fault but the
  // title threw the version away): the title the story desk wrote, on screen too; wrong captions put right or left out.
  while (post.status === QUALITY_EXIT) {
    const q = JSON.parse(readFileSync('out/quality.json', 'utf8'))
    desks += q.asked ?? WHOLE_CHECK
    if (!q.repair || desks + q.again > SLOT_DESKS) break
    let mended = false
    if (q.fixes.title && repairs.includes('title')) {
      const better = hookOf(q.fixes.title)
      if (better) { hook = better; title = `${prefix}${hook}`; mended = true; log(`same video, new title: ${hook}`) }
    }
    if ((q.fixes.captions?.length || q.fixes.dropCaptions) && repairs.includes('captions')) {
      let right = 0
      for (const p of parts) {
        const m = mendCaptions(JSON.parse(readFileSync(p.captions, 'utf8')), q.fixes.captions)
        if (m.changed) writeFileSync(p.captions, JSON.stringify(m.segments))
        right += m.changed
        for (const w of q.fixes.captions ?? []) if (w.right && w.text.length > 3 && p.headline.includes(w.text)) { p.headline = p.headline.replace(w.text, w.right); right++ }
      }
      if (!right) for (const p of parts) writeFileSync(p.captions, '[]')
      mended = true
      log(right ? `same video, ${right} captions put right or left out` : 'same video without captions')
    }
    // A title that does not fit the screen: the small fault it was about is no reason to stop the package.
    if (!mended && !q.reasons.every((x) => x.small)) break
    repairs = offer(repairs.filter((x) => !(x === 'title' ? q.fixes.title : q.fixes.captions?.length || q.fixes.dropCaptions)))
    ;({ post } = finish(hook, title, repairs, q.carry))
  }
  if (post.status === QUALITY_EXIT) {
    const q = JSON.parse(readFileSync('out/quality.json', 'utf8'))
    // A check that could not run, or publishing stopped in Admin: another version would not change that.
    if (q.error || q.stopped) { log(`not published: ${q.reasons.map((x) => x.what).join('; ')}`); return { done: true } }
    // A clip with the fault in its own picture (another story's headline burned in) would stop the next version too.
    const shown = (() => { try { return JSON.parse(readFileSync('out/reel-shown.json', 'utf8')) } catch { return [] } })()
    const ours = [hook, r.plan.intro, r.plan.outro, ...parts.flatMap((p) => [p.headline, p.say, ...JSON.parse(readFileSync(p.captions, 'utf8')).map((c) => c.text)])]
    const spoiled = spoiledClips(q, shown, ours)
    for (const i of spoiled) log(`left out of the next version, the fault is in the clip's own picture: ${parts[i].title}`)
    return { reasons: q.reasons.map((x) => x.what), drop: [...unfit, ...[...(q.fixes.dropStories ?? []), ...spoiled].map((i) => parts[i]?.clip).filter(Boolean)] }
  }
  log(post.status === 0 ? `posted: ${title}` : 'posting failed (see the log above)')
  if (post.status !== 0) process.exitCode = 1
  return { done: true }
}

main().then(summary).catch((e) => { log(`IANS package failed: ${e.message}${netCause(e)}`); summary(); process.exit(1) })
