import { NextResponse } from 'next/server'
import { checkPayload, summarisePayload, verifyChallenge, webhookIds } from '@/lib/whatsappWebhook'

/**
 * WhatsApp webhook for the business number, connected through Dualhook (Coexistence).
 * GET: Meta's verification handshake with WHATSAPP_WEBHOOK_VERIFY_TOKEN.
 * POST: messages, statuses and Coexistence events. Answered with 200 at once (Meta retries
 * anything else); nothing is stored, only field names, message types and ids are logged.
 */
export const dynamic = 'force-dynamic'

const NO_STORE = { 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' }

export async function GET(request: Request) {
  const challenge = verifyChallenge(new URL(request.url).searchParams, process.env.WHATSAPP_WEBHOOK_VERIFY_TOKEN)
  if (challenge === null) return new NextResponse('Forbidden', { status: 403, headers: NO_STORE })
  return new NextResponse(challenge, { status: 200, headers: { ...NO_STORE, 'Content-Type': 'text/plain' } })
}

export async function POST(request: Request) {
  let body: unknown
  try {
    body = await request.json()
  } catch {
    return new NextResponse('Bad request', { status: 400, headers: NO_STORE })
  }

  const ids = webhookIds(process.env.WHATSAPP_WABA_ID, process.env.WHATSAPP_PHONE_NUMBER_ID)
  const check = checkPayload(body, ids)
  if (!check.ok) {
    console.warn(`WhatsApp webhook refused: ${check.reason}`)
    return new NextResponse('Unauthorized', { status: 401, headers: NO_STORE })
  }

  const event = request.headers.get('x-dualhook-event')
  const lines = summarisePayload(body)
  const learning = check.learning
    ? ` (IDs not set yet: WABA ${check.wabaIds.join(',') || '-'}, phone_number_id ${check.phoneNumberIds.join(',') || '-'})`
    : ''
  console.log(`WhatsApp webhook${event ? ` [${event}]` : ''}: ${lines.join('; ') || 'empty'}${learning}`)

  return new NextResponse('OK', { status: 200, headers: NO_STORE })
}
