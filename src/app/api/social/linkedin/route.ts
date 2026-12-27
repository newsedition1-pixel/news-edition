import { NextRequest, NextResponse } from 'next/server'
import { requireAdmin } from '@/lib/dal'
import { linkedInClient, linkedInConnect, linkedInConsentUrl, linkedInDisconnect, linkedInStatus } from '@/lib/social/linkedinAuth'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/**
 * One page for a site admin to connect the NewsEdition LinkedIn company Page, once: "Open LinkedIn", allow, and LinkedIn
 * sends the browser back here with a code, which is swapped for the tokens. Nothing is typed into chat.
 */
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string)

function page(body: string, status = 200) {
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Connect LinkedIn · NewsEdition</title>
<style>body{font-family:system-ui,sans-serif;max-width:640px;margin:40px auto;padding:0 16px;line-height:1.5;color:#0f172a}a.btn,button{display:inline-block;background:#0a66c2;color:#fff;border:0;border-radius:8px;padding:10px 16px;font-size:16px;text-decoration:none;cursor:pointer}.ok{color:#15803d}.err{color:#b91c1c}.muted{color:#64748b;font-size:14px}</style></head><body><h1>Connect the LinkedIn Page</h1>${body}</body></html>`
  return new NextResponse(html, { status, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } })
}

async function view(note = '') {
  if (!linkedInClient()) return page(`${note}<p class="err">The site has no LinkedIn app keys yet (LINKEDIN_CLIENT_ID and LINKEDIN_CLIENT_SECRET in Vercel).</p>`)
  const status = await linkedInStatus()
  const url = await linkedInConsentUrl()
  const until = status.expiresAt ? new Date(status.expiresAt).toISOString().slice(0, 10) : ''
  const connected = status.connected
    ? `<p class="ok">Connected since ${esc((status.at ?? '').slice(0, 10))}; access runs until ${esc(until)}${status.renews ? ' and renews by itself' : '. Connect again before then'}.</p><form method="post"><input type="hidden" name="action" value="disconnect"><button>Disconnect</button></form><hr>`
    : ''
  return page(`${note}${connected}
<p>Open LinkedIn, sign in as an admin of the NewsEdition.in Page, and allow access. LinkedIn then brings you back here.</p>
<p><a class="btn" href="${esc(url ?? '#')}">Open LinkedIn</a></p>
<p class="muted">The site keeps the access encrypted and only uses it to post NewsEdition's articles, videos, statement cards and breaking news on the company Page.</p>`)
}

function isRedirect(error: unknown): boolean {
  return !!error && typeof error === 'object' && 'digest' in error && typeof error.digest === 'string' && error.digest.startsWith('NEXT_REDIRECT')
}

export async function GET(request: NextRequest) {
  try {
    await requireAdmin()
    const q = request.nextUrl.searchParams
    const code = q.get('code')
    const state = q.get('state')
    if (q.get('error')) return view(`<p class="err">LinkedIn said: ${esc(q.get('error_description') ?? q.get('error') ?? '')}</p>`)
    if (code && state && /^[\w.~-]{10,1024}$/.test(code)) {
      const r = await linkedInConnect(code, state)
      return view(r.ok ? '<p class="ok">LinkedIn connected. The site can post on the company Page now.</p>' : `<p class="err">${esc(r.error)}</p>`)
    }
    return view()
  } catch (error) {
    if (isRedirect(error)) throw error
    console.error('LinkedIn connect page error:', error)
    return page('<p class="err">Something went wrong. Try again.</p>', 500)
  }
}

export async function POST(request: NextRequest) {
  try {
    await requireAdmin()
    const origin = request.headers.get('origin')
    if (origin && origin !== request.nextUrl.origin) return page('<p class="err">Open this page on the site itself.</p>', 403)
    const form = await request.formData()
    if (form.get('action') === 'disconnect') {
      await linkedInDisconnect()
      return view('<p class="ok">LinkedIn disconnected.</p>')
    }
    return view()
  } catch (error) {
    if (isRedirect(error)) throw error
    console.error('LinkedIn connect error:', error)
    return page('<p class="err">Something went wrong. Try again.</p>', 500)
  }
}
