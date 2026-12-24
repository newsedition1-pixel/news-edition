import { NextRequest, NextResponse } from 'next/server'
import { requireAdmin } from '@/lib/dal'
import { parseReturn, youtubeClient, youtubeConnect, youtubeConsentUrl, youtubeDisconnect, youtubeStatus } from '@/lib/newsroom/youtube'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/**
 * One page for a site admin or the owner to connect the NewsEdition YouTube channel to the AI newsroom, once:
 * step 1 opens Google, step 2 takes the address the browser lands on afterwards. Nothing is typed into chat.
 */
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string)

function page(body: string, status = 200) {
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Connect YouTube · NewsEdition</title>
<style>body{font-family:system-ui,sans-serif;max-width:640px;margin:40px auto;padding:0 16px;line-height:1.5;color:#0f172a}a.btn,button{display:inline-block;background:#cc0001;color:#fff;border:0;border-radius:8px;padding:10px 16px;font-size:16px;text-decoration:none;cursor:pointer}textarea{width:100%;min-height:90px;font-size:14px}.ok{color:#15803d}.err{color:#b91c1c}.muted{color:#64748b;font-size:14px}</style></head><body><h1>Connect YouTube to the AI newsroom</h1>${body}</body></html>`
  return new NextResponse(html, { status, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } })
}

async function view(note = '') {
  const status = await youtubeStatus()
  if (!youtubeClient()) return page(`${note}<p class="err">The site has no Google OAuth client (GOOGLE_INDEXING_CLIENT_ID / SECRET).</p>`)
  const connected = status.connected
    ? `<p class="ok">Connected to <b>${esc(status.channel ?? '')}</b> since ${esc((status.at ?? '').slice(0, 10))}.</p><form method="post"><input type="hidden" name="action" value="disconnect"><button>Disconnect</button></form><hr>`
    : ''
  return page(`${note}${connected}
<p><b>Step 1.</b> Open Google, sign in with the account that owns the NewsEdition YouTube channel, and allow access. If Google says the app is not verified, choose <i>Advanced</i>, then continue.</p>
<p><a class="btn" href="?start=1" target="_blank" rel="noopener">Open Google</a></p>
<p><b>Step 2.</b> Google then opens a page that does not load (its address starts with <code>localhost:3001</code>). That is expected. Copy the whole address from the address bar and paste it here:</p>
<form method="post"><input type="hidden" name="action" value="connect"><textarea name="pasted" required placeholder="http://localhost:3001/oauth2callback?state=...&code=..."></textarea><p><button>Connect YouTube</button></p></form>
<p class="muted">The site keeps the access encrypted and only uses it to upload the newsroom videos. You can disconnect here, or remove access any time in your Google account under Security, Third-party access.</p>`)
}

function isRedirect(error: unknown): boolean {
  return !!error && typeof error === 'object' && 'digest' in error && typeof error.digest === 'string' && error.digest.startsWith('NEXT_REDIRECT')
}

export async function GET(request: NextRequest) {
  try {
    await requireAdmin()
    // A sign-in starts only on the Open Google press, so reloading this page never voids one already open.
    if (request.nextUrl.searchParams.get('start') === '1') {
      const url = await youtubeConsentUrl()
      return url ? NextResponse.redirect(url, 303) : view()
    }
    // When YOUTUBE_REDIRECT_URI points back at this page, Google's answer arrives here directly.
    const back = parseReturn(request.nextUrl.search)
    if (back) {
      const r = await youtubeConnect(back.code, back.state)
      return view(r.ok ? `<p class="ok">YouTube connected: <b>${esc(r.channel)}</b>.</p>` : `<p class="err">${esc(r.error)}</p>`)
    }
    return view()
  } catch (error) {
    if (isRedirect(error)) throw error
    console.error('YouTube connect page error:', error)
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
      await youtubeDisconnect()
      return view('<p class="ok">YouTube disconnected.</p>')
    }
    const back = parseReturn(String(form.get('pasted') ?? ''))
    if (!back) return view('<p class="err">That address has no sign-in code. Copy the whole address after Google sends you back.</p>')
    const r = await youtubeConnect(back.code, back.state)
    return view(r.ok ? `<p class="ok">YouTube connected: <b>${esc(r.channel)}</b>. The newsroom can upload now.</p>` : `<p class="err">${esc(r.error)}</p>`)
  } catch (error) {
    if (isRedirect(error)) throw error
    console.error('YouTube connect error:', error)
    return page('<p class="err">Something went wrong. Try again.</p>', 500)
  }
}
