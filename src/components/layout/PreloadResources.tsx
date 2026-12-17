'use client'
import { preconnect } from 'react-dom'
import { mediaBase } from '@/lib/media/keys'

// React's resource-hint APIs are no-ops in Server Components — this tiny
// client component emits them into <head> during SSR (pattern from the
// Next.js "preloading resources" docs).
// The LCP image preloads live in the root layout as <link> tags because
// ReactDOM.preload does not support the media attribute needed for the
// mobile/desktop variant split.
export function PreloadResources() {
  // Hero/cover images load from Vercel Blob once NEXT_PUBLIC_MEDIA_BASE_URL is set, from Cloudinary
  // before that — warm up the connection early
  preconnect(mediaBase() || 'https://res.cloudinary.com')
  return null
}
