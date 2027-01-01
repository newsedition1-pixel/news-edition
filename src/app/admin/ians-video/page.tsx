import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { requireAdmin } from '@/lib/dal'
import { iansSlug, readIansForm } from '@/lib/ians/form'
import { getSetting, setSetting } from '@/lib/settings'
import { GRAPHIC_LOG_KEY, parseGraphicLog } from '@/lib/reel/graphicPure'
import { CLIP_QUEUE_KEY, parseQueue } from '@/lib/ians/clipQueue'
import { parseQualityLog, QUALITY_LOG_KEY, VIDEO_PUBLISH_KEY } from '@/lib/video/qualityPure'
import { storyOverview } from '@/lib/social/storyRun'
import styles from './page.module.scss'

export const metadata: Metadata = { title: 'IANS Video' }
export const dynamic = 'force-dynamic'

const WORKFLOW_URL = 'https://api.github.com/repos/newsedition1-pixel/news-edition/actions/workflows/reel-post.yml/dispatches'

/** Starts reel-post.yml with "ians" ticked for one clip from the form. */
async function postClip(formData: FormData) {
  'use server'
  await requireAdmin()
  const read = readIansForm({
    drive: String(formData.get('drive') ?? ''),
    headline: String(formData.get('headline') ?? ''),
    caption: String(formData.get('caption') ?? ''),
  })
  if (!read.ok) redirect(`/admin/ians-video?error=${encodeURIComponent(read.error)}`)
  const token = process.env.NEWSROOM_GITHUB_TOKEN
  if (!token) redirect(`/admin/ians-video?error=${encodeURIComponent('NEWSROOM_GITHUB_TOKEN is not set on the site.')}`)
  const { file, title, caption } = read.form
  let failed = ''
  try {
    const res = await fetch(WORKFLOW_URL, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', 'Content-Type': 'application/json' },
      body: JSON.stringify({ ref: 'master', inputs: { slug: iansSlug(), file, title, description: '', caption, publish_at: '', youtube: 'true', test: 'false', ians: 'true' } }),
      signal: AbortSignal.timeout(15000),
    })
    if (!res.ok) {
      console.error('IANS video dispatch failed:', res.status, (await res.text()).slice(0, 300))
      failed = `GitHub refused the run (${res.status}).`
    }
  } catch (error) {
    console.error('IANS video dispatch error:', error)
    failed = 'Could not reach GitHub.'
  }
  redirect(failed ? `/admin/ians-video?error=${encodeURIComponent(failed)}` : '/admin/ians-video?started=1')
}

/** Stops or starts every automatic video. It never skips the check: started again, each video is still checked. */
async function setPublishing(formData: FormData) {
  'use server'
  await requireAdmin()
  await setSetting(VIDEO_PUBLISH_KEY, formData.get('to') === 'off' ? 'off' : 'on')
  redirect('/admin/ians-video#quality')
}

const DESK_NAMES: Record<string, string> = { story: 'Story', edit: 'Clips', language: 'Language', look: 'Look', final: 'Final editor' }

export default async function IansVideoPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireAdmin()
  const q = await searchParams
  const error = typeof q.error === 'string' ? q.error.slice(0, 200) : ''
  const started = typeof q.started === 'string' ? q.started : ''
  // Videos the graphic-visuals filter kept off YouTube (owner 31 Dec 2026, "filter lagao"); they still went to Facebook, Instagram and X.
  const skipped = parseGraphicLog(await getSetting(GRAPHIC_LOG_KEY).catch(() => null)).slice(0, 30)
  // IANS clips as website articles (owner 31 Dec 2026; lib/ians/clipQueue.ts).
  const clips = parseQueue(await getSetting(CLIP_QUEUE_KEY).catch(() => null)).slice(0, 30)
  // Every finished video's verdict from the quality team (owner 1 Jan 2027; /api/video-check).
  const verdicts = parseQualityLog(await getSetting(QUALITY_LOG_KEY).catch(() => null)).slice(0, 60)
  // The day's stories on Instagram and Facebook (owner 1 Jan 2027; lib/social/stories.ts).
  const stories = await storyOverview()
  const stopped = (await getSetting(VIDEO_PUBLISH_KEY).catch(() => null)) === 'off'
  const when = (iso: string) => new Date(iso).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })
  return (
    <div className={styles.page}>
      <div className={styles.header}>
        <h1 className={styles.title}>IANS Video</h1>
        <p className={styles.subtitle}>
          One IANS clip as a NewsEdition Reel on YouTube Shorts, Instagram, Facebook and X (up to 140 s on X). Pick a clip shot by IANS itself on the IANS video wire (skip clips marked &quot;Source: …&quot; from another channel) and paste its RAW video link, or put the MP4 in Google Drive shared as &quot;Anyone with the link&quot; and paste that link.
        </p>
      </div>
      {started && <p className={styles.ok}>Started. The Reel goes out in about 10 minutes; the run is in GitHub Actions under &quot;Reel post&quot;.</p>}
      {error && <p className={styles.error}>{error}</p>}
      <form action={postClip} className={styles.form}>
        <label className={styles.label}>IANS clip link or Google Drive link of the MP4<input name="drive" required className={styles.input} placeholder="https://d2lnbwhcsmj8tp.cloudfront.net/videos/….mp4 or https://drive.google.com/file/d/…/view" /></label>
        <label className={styles.label}>Hindi headline (on screen and the YouTube title)<input name="headline" required maxLength={100} className={styles.input} /></label>
        <label className={styles.label}>Caption for Instagram, Facebook and X (optional; the headline is used when empty)<textarea name="caption" rows={4} maxLength={2000} className={styles.input} /></label>
        <button type="submit" className={styles.button}>Make the Reel and post</button>
      </form>
      <section className={styles.header} id="quality">
        <h2 className={styles.subtitle}><strong>Quality check: every video before it is published</strong></h2>
        <p className={styles.subtitle}>
          Five desks look at each finished video (story, clips, language, look, then the final editor). Any one of them can stop it; it is then made again with the reasons and checked again, and when it still fails it is not published. A check that cannot run also means no publishing.
        </p>
        <form action={setPublishing}>
          <input type="hidden" name="to" value={stopped ? 'on' : 'off'} />
          <p className={stopped ? styles.error : styles.ok}>{stopped ? 'All automatic videos are stopped.' : 'Automatic videos are on: only the ones that pass are published.'}</p>
          <button type="submit" className={styles.button}>{stopped ? 'Start automatic videos again' : 'Stop all automatic videos'}</button>
        </form>
        {verdicts.length === 0 ? (
          <p className={styles.subtitle}>No video checked yet.</p>
        ) : (
          <ul className={styles.log}>
            {verdicts.map((e, i) => (
              <li key={`${e.at}-${i}`}>
                <span className={styles.logWhen}>{when(e.at)}</span> <strong>{e.pass ? 'PASSED' : 'STOPPED'}</strong>{e.attempt > 1 ? ` (version ${e.attempt})` : ''} · {e.kind} · {e.title}
                <span className={styles.logWhen}> {Object.entries(e.desks ?? {}).map(([k, d]) => `${DESK_NAMES[k] ?? k} ${d.score}${d.pass ? '' : ' ✗'}`).join(' · ')}</span>
                {!e.pass && e.reasons.length > 0 ? <ul>{e.reasons.map((r, k) => <li key={k} className={styles.logWhen}>{r}</li>)}</ul> : null}
              </li>
            ))}
          </ul>
        )}
      </section>
      <section className={styles.header} id="stories">
        <h2 className={styles.subtitle}><strong>Stories on Instagram and Facebook</strong></h2>
        <p className={styles.subtitle}>
          Three to five of the day&apos;s best posts, at 9 AM, 12:30 PM, 3:30 PM, 6:30 PM and 10 PM IST: IANS Reels and news packages that passed the quality check and are already on that handle, and big breaking flashes on Facebook. No post is used twice on a handle. Off: SOCIAL_STORIES=off on the site.
        </p>
        {stories.waiting.length > 0 && <p className={styles.subtitle}>Waiting for the next time: {stories.waiting.slice(0, 6).map((w) => `${w.title} (${w.net})`).join(' · ')}</p>}
        {stories.log.length === 0 ? (
          <p className={styles.subtitle}>No story yet.</p>
        ) : (
          <ul className={styles.log}>
            {stories.log.slice(0, 30).map((e, i) => (
              <li key={`${e.net}-${e.slot}-${e.id}-${i}`}>
                <span className={styles.logWhen}>{when(e.at)}</span> <strong>{e.status}</strong> · {e.net} · {e.title}
                <span className={styles.logWhen}> ({e.kind}, {e.as}, {e.score}{e.note ? `: ${e.note}` : ''})</span>
              </li>
            ))}
          </ul>
        )}
      </section>
      <section className={styles.header}>
        <h2 className={styles.subtitle}><strong>IANS clips as website articles</strong></h2>
        <p className={styles.subtitle}>
          After an IANS clip goes out as a Reel, its video is kept on the site and the news schedule writes an English article on the statement, with the video at the top (or adds the video to our article on the same event). These articles count inside the daily article limits. Clips kept off YouTube by the graphic-visuals filter are never used. Off: repository variable IANS_SITE_ARTICLES=off (or IANS_ARTICLES=off on the site).
        </p>
        {clips.length === 0 ? (
          <p className={styles.subtitle}>No clip yet.</p>
        ) : (
          <ul className={styles.log}>
            {clips.map((c) => (
              <li key={c.slug}>
                <span className={styles.logWhen}>{when(c.doneAt ?? c.readyAt ?? c.at)}</span>{' '}
                <strong>{c.status}</strong> · {c.statement?.headline || c.title}
                {c.articleSlug ? <> · <a href={`/article/${c.articleSlug}`}>/article/{c.articleSlug}</a></> : null}
                {c.result ? <span className={styles.logWhen}> ({c.result})</span> : null}
              </li>
            ))}
          </ul>
        )}
      </section>
      <section className={styles.header}>
        <h2 className={styles.subtitle}><strong>Kept off YouTube by the graphic-visuals filter</strong></h2>
        <p className={styles.subtitle}>
          Before every YouTube upload (IANS Reels, IANS packages, 3D packages, daily Reels) a few frames are checked for blood, injured people, dead bodies or clear violence. These went to Facebook, Instagram and X as usual, but not to YouTube. Repository variable YT_GRAPHIC_FILTER=off turns the check off.
        </p>
        {skipped.length === 0 ? (
          <p className={styles.subtitle}>Nothing kept off yet.</p>
        ) : (
          <ul className={styles.log}>
            {skipped.map((e, i) => (
              <li key={`${e.at}-${i}`}>
                <span className={styles.logWhen}>{new Date(e.at).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}</span>{' '}
                <strong>{e.verdict}</strong> · {e.source || 'upload'} · {e.title || '(no title)'}
                {e.reason ? <span className={styles.logWhen}> ({e.reason})</span> : null}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  )
}
