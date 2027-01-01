import type { Desk, DeskLogEntry } from '@/lib/news/finalDesks'
import styles from './ScheduleCard.module.scss'

function formatWhen(iso: string): string {
  return new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kolkata' }).format(new Date(iso))
}

const DESKS: { id: Desk; name: string }[] = [
  { id: 'facts', name: 'Facts' },
  { id: 'headline', name: 'Headline & SEO' },
  { id: 'reader', name: 'Reader & AdSense' },
  { id: 'final', name: 'Final editor' },
]

const OUTCOME: Record<DeskLogEntry['outcome'], string> = { pass: 'Passed', corrected: 'Corrected, then passed', held: 'Stopped (draft)', error: 'No answer, waits' }

/** The last articles and what each desk of the team said before they could go live. */
export function DeskCard({ log, on }: { log: DeskLogEntry[]; on: boolean }) {
  const n = (o: DeskLogEntry['outcome']) => log.filter((e) => e.outcome === o).length
  return (
    <section className={styles.card} aria-label="Final desks">
      <div className={styles.head}>
        <h2 className={styles.title}>Final desks</h2>
      </div>
      <p className={styles.note}>
        Every finished article is read by three desks (facts, headline and SEO, reader and AdSense) and then by the final editor. Only the final editor&apos;s pass puts it live. A
        fault is corrected once and read again; if it is still not right, or a desk does not answer, the article is not published. Status: <strong>{on ? 'on' : 'off (NEWS_FINAL_DESK=off)'}</strong>.
      </p>
      {log.length === 0 ? (
        <p className={styles.note}>Nothing read yet. The next article will appear here.</p>
      ) : (
        <>
          <p className={styles.note}>
            Last {log.length}: {n('pass')} passed, {n('corrected')} corrected and passed, {n('held')} stopped{n('error') ? `, ${n('error')} waiting` : ''}.
          </p>
          <table className={styles.table}>
            <thead>
              <tr><th>Article</th>{DESKS.map((d) => <th key={d.id}>{d.name}</th>)}<th>Result</th><th>When</th></tr>
            </thead>
            <tbody>
              {log.slice(0, 12).map((e) => (
                <tr key={`${e.slug}-${e.at}`}>
                  <td>
                    <a href={e.outcome === 'pass' || e.outcome === 'corrected' ? `/article/${e.slug}` : '/admin/articles'}>{e.title.length > 60 ? `${e.title.slice(0, 57)}…` : e.title}</a>
                    {e.reasons.length > 0 && <div className={e.outcome === 'held' ? styles.error : undefined}>{e.reasons.slice(0, 4).join('; ')}</div>}
                    {e.outcome === 'corrected' && <div>{e.changes.slice(0, 4).join('; ')}</div>}
                  </td>
                  {DESKS.map((d) => <td key={d.id}>{e.desks[d.id] ?? '-'}</td>)}
                  <td className={e.outcome === 'held' ? styles.missing : e.outcome === 'error' ? undefined : styles.ok}>{OUTCOME[e.outcome]}</td>
                  <td>{formatWhen(e.at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
    </section>
  )
}
