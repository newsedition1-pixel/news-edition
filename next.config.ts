import type { NextConfig } from 'next'
import path from 'path'
import fs from 'fs'

const stylesDir = path.join(__dirname, 'src/styles')
const variables = fs.readFileSync(path.join(stylesDir, '_variables.scss'), 'utf8')
const mixins = fs.readFileSync(path.join(stylesDir, '_mixins.scss'), 'utf8')

const nextConfig: NextConfig = {
  // FIX: Hides "x-powered-by: Next.js" from response headers.
  // Seobility flagged this as "unnecessary" info leakage (Server score issue).
  poweredByHeader: false,

  // The breaking posters (lib/social/breakingPoster.ts) read their Hindi/English font files at run time.
  outputFileTracingIncludes: {
    '/api/cron/breaking': ['./src/assets/fonts/**'],
    '/api/cron/news': ['./src/assets/fonts/**'],
  },

  sassOptions: {
    additionalData: `${variables}\n${mixins}\n`,
  },

  images: {
    // Bypass Vercel's image optimizer — Cloudinary handles optimization on its
    // own CDN (see src/lib/imageLoader.ts). This keeps Vercel's metered
    // "Image Optimization - Transformations" usage at zero.
    loader: 'custom',
    loaderFile: './src/lib/imageLoader.ts',
    remotePatterns: [
      { hostname: 'res.cloudinary.com' },
      // Vercel Blob store that holds the pictures since December 2026 (lib/media/keys.ts)
      { protocol: 'https', hostname: '*.public.blob.vercel-storage.com' },
      { hostname: 'lh3.googleusercontent.com' },
      { hostname: 'avatars.githubusercontent.com' },
    ],
  },

  async headers() {
    return [
      {
        source: '/(.*)',
        headers: [
          // HSTS: browsers stay on HTTPS for a year. No includeSubDomains/preload on purpose
          // (those are hard to undo if a subdomain ever lacks HTTPS).
          { key: 'Strict-Transport-Security', value: 'max-age=31536000' },
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'X-XSS-Protection', value: '1; mode=block' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
        ],
      },
      {
        // LCP background images — cache forever so repeat views paint
        // instantly. If an image ever changes, rename the file (and refs).
        source: '/:file(lcp-bg.*\\.jpg)',
        headers: [
          { key: 'Cache-Control', value: 'public, max-age=31536000, immutable' },
        ],
      },
    ]
  },
}

export default nextConfig
