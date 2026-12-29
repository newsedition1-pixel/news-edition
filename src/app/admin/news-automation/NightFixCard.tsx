import type { NightLogEntry } from '@/lib/news/nightFix'
import styles from './ScheduleCard.module.scss'

function formatWhen(iso: string): string {
  return new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kolkata' }).format(new Date(iso))
}

/** What the nightly quality fix changed (lib/news/nightFix.ts). */
export function NightFixCard({ log }: { log: NightLogEntry[] }) {
  const recent = log.slice(0, 15)
  return (
    <section className={styles.card} aria-label="Nightly quality fix">
      <div className={styles.head}>
        <h2 className={styles.title}>Nightly quality fix</h2>
      </div>
      <p className={styles.note}>
        Every night at 9 PM IST the automatic articles of the last day are checked again with the publish rules. What can be repaired
        without writing anything new is repaired (weak FAQs, a guessing or unsupported &ldquo;What it means&rdquo; section, wrong links);
        an article that still fails goes to draft. Nothing is deleted and no new fact is added. The old version is kept: run the
        &ldquo;Night fix&rdquo; workflow on GitHub with the article&rsquo;s slug in &ldquo;restore&rdquo; to put it back.
      </p>
      {recent.length === 0 ? (
        <p className={styles.note}>Nothing changed yet.</p>
      ) : (
        <table className={styles.table}>
          <thead>
            <tr><th>Article</th><th>What changed</th><th>Result</th><th>When</th></tr>
          </thead>
          <tbody>
            {recent.map((e) => (
              <tr key={`${e.slug}-${e.at}`}>
                <td><a href={e.drafted ? '/admin/articles' : `/article/${e.slug}`}>{e.title.length > 60 ? `${e.title.slice(0, 57)}…` : e.title}</a></td>
                <td>{[...e.changes, ...e.remaining, ...(e.flags ?? []).map((f) => `needs an editor: ${f}`)].join('; ') || '-'}</td>
                <td className={e.drafted ? styles.missing : styles.ok}>{e.drafted ? 'Moved to draft' : 'Fixed'}</td>
                <td>{formatWhen(e.at)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  )
}
