import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { requireAdmin } from '@/lib/dal'
import { iansSlug, readIansForm } from '@/lib/ians/form'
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
    test: formData.get('test') === 'on',
  })
  if (!read.ok) redirect(`/admin/ians-video?error=${encodeURIComponent(read.error)}`)
  const token = process.env.NEWSROOM_GITHUB_TOKEN
  if (!token) redirect(`/admin/ians-video?error=${encodeURIComponent('NEWSROOM_GITHUB_TOKEN is not set on the site.')}`)
  const { file, title, caption, test } = read.form
  let failed = ''
  try {
    const res = await fetch(WORKFLOW_URL, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', 'Content-Type': 'application/json' },
      body: JSON.stringify({ ref: 'master', inputs: { slug: iansSlug(), file, title, description: '', caption, publish_at: '', youtube: 'true', test: test ? 'true' : 'false', ians: 'true' } }),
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
  redirect(failed ? `/admin/ians-video?error=${encodeURIComponent(failed)}` : `/admin/ians-video?started=${test ? 'test' : '1'}`)
}

export default async function IansVideoPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireAdmin()
  const q = await searchParams
  const error = typeof q.error === 'string' ? q.error.slice(0, 200) : ''
  const started = typeof q.started === 'string' ? q.started : ''
  return (
    <div className={styles.page}>
      <div className={styles.header}>
        <h1 className={styles.title}>IANS Video</h1>
        <p className={styles.subtitle}>
          One IANS clip as a NewsEdition Reel on YouTube Shorts, Instagram, Facebook and X (up to 140 s on X). Download the RAW video of a clip shot by IANS itself from the IANS video wire (skip clips marked &quot;Source: …&quot; from another channel), put it in Google Drive shared as &quot;Anyone with the link&quot;, and paste the link here. &quot;Video: IANS&quot; stays on screen for the whole video. Nothing runs until the repository variable IANS_VIDEO is &quot;on&quot;.
        </p>
      </div>
      {started && <p className={styles.ok}>{started === 'test' ? 'Test run started: the video is made and checked, nothing is posted.' : 'Started. The Reel goes out in about 10 minutes; the run is in GitHub Actions under "Reel post".'}</p>}
      {error && <p className={styles.error}>{error}</p>}
      <form action={postClip} className={styles.form}>
        <label className={styles.label}>Google Drive link of the MP4<input name="drive" required className={styles.input} placeholder="https://drive.google.com/file/d/…/view" /></label>
        <label className={styles.label}>Hindi headline (on screen and the YouTube title)<input name="headline" required maxLength={100} className={styles.input} /></label>
        <label className={styles.label}>Caption for Instagram, Facebook and X (optional; the headline is used when empty)<textarea name="caption" rows={4} maxLength={2000} className={styles.input} /></label>
        <label className={styles.check}><input type="checkbox" name="test" /> Test only: make the video, post nothing</label>
        <button type="submit" className={styles.button}>Make the Reel and post</button>
      </form>
    </div>
  )
}
