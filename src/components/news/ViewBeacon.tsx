'use client'
import { useEffect } from 'react'

/** Counts one view of the article per browser session (lib/views.ts). Renders nothing. */
export function ViewBeacon({ slug }: { slug: string }) {
  useEffect(() => {
    const key = `ne-viewed:${slug}`
    try {
      if (sessionStorage.getItem(key)) return
      sessionStorage.setItem(key, '1')
    } catch {
      // Private mode without storage: still count the view.
    }
    const body = JSON.stringify({ slug })
    const sent = typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function' && navigator.sendBeacon('/api/views', body)
    if (!sent) fetch('/api/views', { method: 'POST', body, keepalive: true }).catch(() => undefined)
  }, [slug])
  return null
}
