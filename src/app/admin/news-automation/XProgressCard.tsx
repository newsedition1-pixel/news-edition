import { GOAL_VERIFIED_FOLLOWERS, GOAL_VERIFIED_IMPRESSIONS_90D, type XStats } from '@/lib/social/xstats'
import styles from './ScheduleCard.module.scss'

const KIND_LABEL = { breaking: 'Breaking alerts', video: 'Videos', article: 'Article posts', other: 'Other posts (your own land here)' }

const count = (n: number) => new Intl.NumberFormat('en-IN').format(n)

/** How far the X account is from Original Content Rewards (lib/social/xstats.ts, lib/social/xoriginal.ts). */
export function XProgressCard({ stats, planOn }: { stats: XStats; planOn: boolean }) {
  const today = stats.days[0]
  const before = stats.days.find((d, i) => i >= 7) ?? stats.days[stats.days.length - 1]
  const week = stats.weeks[0]
  const change = today && before && before !== today ? today.followers - before.followers : null
  return (
    <section className={styles.card} aria-label="X monetization progress">
      <div className={styles.head}>
        <h2 className={styles.title}>X monetization progress</h2>
      </div>
      <p className={styles.note}>
        X&rsquo;s Original Content Rewards needs {count(GOAL_VERIFIED_FOLLOWERS)} verified followers and {count(GOAL_VERIFIED_IMPRESSIONS_90D)} Home
        Timeline impressions from verified users in 90 days. Only posts a person writes and posts count; automatic posts do not. X shows
        the verified impressions only in Creator Studio, so the views below are views by everyone. The original-posts plan
        is {planOn ? 'on: breaking alerts, IANS clips and statement cards are posted to X automatically' : 'off (X_ORIGINAL_PLAN=off)'}.
      </p>
      {!today ? (
        <p className={styles.note}>{stats.error && stats.error !== 'reading' ? `Not read yet: ${stats.error}` : 'Not read yet. It is read once a day.'}</p>
      ) : (
        <p className={styles.note}>
          <strong>{count(today.followers)}</strong> followers{change === null ? '' : ` (${change >= 0 ? '+' : ''}${change} since ${before.day})`} ·{' '}
          <strong>{today.verifiedFollowers === null ? 'not given by X' : `${count(today.verifiedFollowers)} of ${count(GOAL_VERIFIED_FOLLOWERS)}`}</strong> verified followers ·
          subscription: {today.subscription ?? 'not given by X'} · read {today.day}
        </p>
      )}
      {week && week.posts > 0 && (
        <>
          <table className={styles.table}>
            <thead>
              <tr><th>Last week ({week.at.slice(0, 10)})</th><th>Posts</th><th>Views</th><th>Views per post</th></tr>
            </thead>
            <tbody>
              {week.kinds.map((k) => (
                <tr key={k.kind}><td>{KIND_LABEL[k.kind]}</td><td>{k.posts}</td><td>{count(k.views)}</td><td>{Math.round(k.views / k.posts)}</td></tr>
              ))}
            </tbody>
          </table>
          <p className={styles.note}>Best posts of that week:</p>
          <ul>
            {week.top.map((p) => (
              <li key={p.id}><a href={`https://x.com/i/status/${p.id}`} target="_blank" rel="noopener noreferrer">{p.text.slice(0, 90)}</a>: {count(p.views)} views</li>
            ))}
          </ul>
        </>
      )}
    </section>
  )
}
