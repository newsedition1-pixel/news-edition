import type { Metadata } from 'next'
import { requireAdmin } from '@/lib/dal'
import { getNewsAutoPublish, getNewsWordLength } from '@/lib/settings'
import { getScheduleStatus } from '@/lib/news/scheduler'
import { NewsAutomation } from './NewsAutomation'
import { ScheduleCard } from './ScheduleCard'
import { SocialCard } from './SocialCard'
import { ReplyDeskCard } from './ReplyDeskCard'
import { XProgressCard } from './XProgressCard'
import { CoverageCard } from './CoverageCard'
import { AuditCard } from './AuditCard'
import { NightFixCard } from './NightFixCard'
import { DeskCard } from './DeskCard'
import { getDeskLog } from '@/lib/news/finalDeskRun'
import { finalDeskOn } from '@/lib/news/finalDesks'
import { getSetting } from '@/lib/settings'
import { isNightLogEntry, NIGHT_LOG_KEY, parseList, type NightLogEntry } from '@/lib/news/nightFix'
import { getAuditLog } from '@/lib/news/auditDb'
import { parseAuditMode } from '@/lib/news/audit'
import { getCoverageStatus } from '@/lib/news/coverage'
import { getSocialStatus } from '@/lib/social/share'
import { getReplyStatus } from '@/lib/social/xinbox'
import { getXStats } from '@/lib/social/xstatsRun'
import { originalPlanOn } from '@/lib/social/xoriginal'
import styles from './page.module.scss'

export const metadata: Metadata = { title: 'News Automation' }

export default async function NewsAutomationPage() {
  await requireAdmin()
  const [defaultWordLength, defaultAutoPublish, schedule, social, replies, coverage, auditLog, xStats] = await Promise.all([getNewsWordLength(), getNewsAutoPublish(), getScheduleStatus(), getSocialStatus(), getReplyStatus(), getCoverageStatus(), getAuditLog(), getXStats()])
  const deskLog = await getDeskLog()
  const nightLog = parseList<NightLogEntry>(await getSetting(NIGHT_LOG_KEY).catch(() => null), isNightLogEntry)
  return (
    <div className={styles.page}>
      <div className={styles.header}>
        <h1 className={styles.title}>News Automation</h1>
        <p className={styles.subtitle}>
          Finds the stories several trusted publishers are carrying right now, rewrites them from the full reports (600+ words, with internal and external links, FAQs, tags and a cover image with the NewsEdition logo) and saves each one that passes every check, published or as a draft as you choose below.
        </p>
      </div>
      <ScheduleCard initial={schedule} />
      <CoverageCard rows={coverage} />
      <DeskCard log={deskLog} on={finalDeskOn(process.env.NEWS_FINAL_DESK)} />
      <AuditCard log={auditLog} mode={parseAuditMode(process.env.NEWS_AUDIT_MODE)} />
      <NightFixCard log={nightLog} />
      <SocialCard initial={social} />
      <XProgressCard stats={xStats} planOn={originalPlanOn(process.env)} />
      <ReplyDeskCard initial={replies} />
      <NewsAutomation defaultWordLength={defaultWordLength} defaultAutoPublish={defaultAutoPublish} />
    </div>
  )
}
