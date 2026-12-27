import Link from 'next/link'
import styles from './BreakingTicker.module.scss'
import type { TickerItem } from '@/lib/news/ticker'

interface BreakingTickerProps {
  /** Fresh breaking items only (lib/news/ticker.ts): the ticker is hidden when there are none. */
  items: Pick<TickerItem, 'key' | 'text' | 'href' | 'external'>[]
}

export function BreakingTicker({ items }: BreakingTickerProps) {
  if (!items.length) return null

  // Duplicate items for seamless loop
  const doubled = [...items, ...items]

  return (
    <div className={styles.ticker} role="marquee" aria-label="Breaking news">
      <div className={styles.label}>Breaking</div>
      <div className={styles.marquee}>
        <div className={styles.track}>
          {doubled.map((item, i) =>
            item.external ? (
              <a
                key={`${item.key}-${i}`}
                href={item.href}
                className={styles.item}
                target="_blank"
                rel="noopener noreferrer nofollow"
              >
                {item.text}
              </a>
            ) : (
              <Link key={`${item.key}-${i}`} href={item.href} className={styles.item}>
                {item.text}
              </Link>
            ),
          )}
        </div>
      </div>
    </div>
  )
}
