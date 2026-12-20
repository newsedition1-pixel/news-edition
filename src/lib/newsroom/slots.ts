/**
 * The newsroom's three daily slots, started by the site's own Vercel cron (vercel.json) instead of GitHub's
 * timer, which ran hours late or skipped runs (20 Dec 2026: the 14:00 IST run never started). Pure and
 * unit-tested; the cron route (app/api/cron/newsroom) turns a slot into a workflow_dispatch of newsroom.yml.
 */
export type NewsroomLang = 'hi' | 'en'

/** Vercel cron schedules (UTC) → language: 09:00 IST Hindi, 14:00 IST English, 19:30 IST Hindi. */
export const NEWSROOM_SLOTS: Record<string, NewsroomLang> = {
  '30 3 * * *': 'hi',
  '30 8 * * *': 'en',
  '0 14 * * *': 'hi',
}

/**
 * The language of this call: from the `x-vercel-cron-schedule` header Vercel sends, or `?lang=hi|en` from
 * another caller that holds CRON_SECRET. Null when neither names a slot.
 */
export function slotLang(schedule: string | null | undefined, lang: string | null | undefined): NewsroomLang | null {
  if (schedule && NEWSROOM_SLOTS[schedule.trim()]) return NEWSROOM_SLOTS[schedule.trim()]
  if (lang === 'hi' || lang === 'en') return lang
  return null
}

/** The workflow_dispatch body for a slot run of newsroom.yml on master. */
export function dispatchBody(lang: NewsroomLang) {
  return { ref: 'master', inputs: { lang, test: 'false', publish: 'off', scheduled: 'true' } }
}
