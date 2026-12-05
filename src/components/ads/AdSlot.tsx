'use client'

import { useEffect, useRef } from 'react'
import styles from './AdSlot.module.scss'

declare global {
  interface Window { adsbygoogle?: unknown[] }
}

interface Props {
  /** `ca-pub-…` value for data-ad-client. */
  client: string
  /** Numeric data-ad-slot ID from AdSense > Ads > By ad unit. */
  slot: string
  /** Extra class for placement-specific spacing. */
  className?: string
}

// One responsive AdSense display unit. The box reserves its height before the ad loads, so the
// article text does not jump when the ad arrives (keeps CLS, a Core Web Vital, low).
// Rendered only when the server found a valid publisher and slot ID (see configuredSlotId).
export function AdSlot({ client, slot, className }: Props) {
  const pushed = useRef(false)

  useEffect(() => {
    if (pushed.current) return
    pushed.current = true
    try {
      ;(window.adsbygoogle = window.adsbygoogle || []).push({})
    } catch {
      // The loader script is blocked (ad blocker) or not ready; the slot simply stays empty.
    }
  }, [])

  return (
    <div className={`${styles.wrap} ${className ?? ''}`}>
      <span className={styles.label}>Advertisement</span>
      <ins
        className={`adsbygoogle ${styles.ins}`}
        style={{ display: 'block' }}
        data-ad-client={client}
        data-ad-slot={slot}
        data-ad-format="auto"
        data-full-width-responsive="true"
      />
    </div>
  )
}
