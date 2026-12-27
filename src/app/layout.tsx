import type { Metadata, Viewport } from 'next'
import { Inter } from 'next/font/google'
import Script from 'next/script'
import { ThemeProvider } from '@/components/layout/ThemeProvider'
import { PreloadResources } from '@/components/layout/PreloadResources'
import { FEED_PATH, TWITTER_HANDLE, SITE_LANGUAGE } from '@/lib/seo'
import { adsenseClient, configuredPublisherId } from '@/lib/ads'
import './globals.scss'

const inter = Inter({
  subsets: ['latin'],
  display: 'swap',
  variable: '--font-inter',
})

const siteUrl = process.env.NEXT_PUBLIC_SITE_URL || 'https://newsedition.in'
const siteName = 'NewsEdition'

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  title: {
    default: `${siteName} — Breaking News, Latest Updates`,
    template: `%s | ${siteName}`,
  },
  description: 'Latest India news today: politics, business, world, entertainment and Haryana headlines, updated through the day on NewsEdition.',
  // No <meta keywords>: Google ignores it, and a generic list ("sports", "technology")
  // does not describe a site that does not cover those sections.
  authors: [{ name: siteName, url: siteUrl }],
  // Pages that define their own `alternates` must include this too (see pageAlternates in lib/seo.ts).
  alternates: { types: { 'application/rss+xml': `${siteUrl}${FEED_PATH}` } },
  creator: siteName,
  publisher: siteName,
  robots: {
    index: true,
    follow: true,
    googleBot: { index: true, follow: true, 'max-image-preview': 'large', 'max-snippet': -1 },
  },
  openGraph: {
    type: 'website',
    locale: 'en_IN',
    url: siteUrl,
    siteName,
    title: `${siteName} — Breaking News, Latest Updates`,
    description: 'Latest India news today: politics, business, world, entertainment and Haryana headlines.',
  },
  twitter: {
    card: 'summary_large_image',
    title: siteName,
    description: 'Latest India news today: politics, business, world, entertainment and Haryana headlines.',
    site: TWITTER_HANDLE,
  },
  verification: { google: '8Iz3f_2karh5jShQV1mprOLbpZ_Fvs3ZpOAP1HICFBc' },
  // AdSense site verification. Only present once ADSENSE_PUBLISHER_ID is set (lib/ads.ts).
  other: adsenseClient(configuredPublisherId())
    ? { 'google-adsense-account': adsenseClient(configuredPublisherId()) as string }
    : undefined,
}

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#ffffff' },
    { media: '(prefers-color-scheme: dark)', color: '#0f172a' },
  ],
}

// Applies the saved/system theme before first paint (same precedence as
// ThemeProvider: localStorage, then prefers-color-scheme). Runs as a
// blocking inline script so there is no flash of the wrong theme — this
// replaces the old cookies() read, which forced every page to render
// dynamically and blocked ISR/static caching sitewide.
const themeInitScript = `try{var t=localStorage.getItem('theme');if(t!=='dark'&&t!=='light'){t=window.matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light'}document.documentElement.setAttribute('data-theme',t)}catch(e){}`

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang={SITE_LANGUAGE} suppressHydrationWarning data-theme="light" className={inter.variable}>
      <body>
        <script dangerouslySetInnerHTML={{ __html: themeInitScript }} />
        <PreloadResources />
        <ThemeProvider>
          {children}
        </ThemeProvider>
        <Script
          src="https://www.googletagmanager.com/gtag/js?id=G-72K18E5MZS"
          strategy="afterInteractive"
        />
        <Script id="gtag-init" strategy="afterInteractive">
          {`
            window.dataLayer = window.dataLayer || [];
            function gtag(){dataLayer.push(arguments);}
            gtag('js', new Date());
            gtag('config', 'G-72K18E5MZS');
          `}
        </Script>
      </body>
    </html>
  )
}
