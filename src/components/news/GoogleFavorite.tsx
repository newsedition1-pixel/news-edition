import { siteUrl } from '@/lib/seo'
import styles from './GoogleFavorite.module.scss'

/**
 * "Add NewsEdition to favorites on Google" (weekly improvement round, 1 Jan 2027). Readers who add a site see it more often in
 * Google's Top stories; the large news sites all carry this link and we had none. A plain link to Google's own page
 * (developers.google.com/search/docs/appearance/preferred-sources): no script, no tracking, nothing to slow the article down.
 */
export function GoogleFavorite() {
  return (
    <a
      className={styles.link}
      href={`https://www.google.com/preferences/favorites?q=${new URL(siteUrl).hostname.replace(/^www\./, '')}`}
      target="_blank"
      rel="noopener noreferrer"
    >
      <span aria-hidden="true">★</span> Add NewsEdition to favorites on Google
    </a>
  )
}
