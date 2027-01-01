import { NextResponse } from 'next/server'
import nodemailer from 'nodemailer'
import { requireAdmin } from '@/lib/dal'
import { getSetting, setSetting } from '@/lib/settings'
import { magazineRecipients } from '@/lib/magazine/run'
import { describeSmtpError, mailTestWait, maskEmail, parseMailTestLog, pruneTimes, MAIL_TEST_LOG_KEY, type MailTestResult } from '@/lib/mail/check'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/**
 * Admin > Magazine "Send test mail" (owner 1 Jan 2027, "Haan, dono banao"): one short mail to the owner's own address through
 * the site's SMTP login, the same one the magazine, email-verification and password-reset mails use. The recipient is fixed on
 * the server (MAGAZINE_EMAIL, else the owner account), one press every 2 minutes and 5 a day. It reports what the mail server
 * said and never the password.
 */
function nextRedirect(error: unknown): boolean {
  return !!error && typeof error === 'object' && 'digest' in error && typeof error.digest === 'string' && error.digest.startsWith('NEXT_REDIRECT')
}

export async function GET() {
  try {
    await requireAdmin()
    const log = parseMailTestLog(await getSetting(MAIL_TEST_LOG_KEY))
    return NextResponse.json({ last: log.last, waitMs: mailTestWait(log.times, Date.now()) })
  } catch (error) {
    if (nextRedirect(error)) throw error
    console.error('Mail test status error:', error)
    return NextResponse.json({ error: 'Could not load the last test' }, { status: 500 })
  }
}

export async function POST() {
  try {
    const session = await requireAdmin()
    const now = Date.now()
    const log = parseMailTestLog(await getSetting(MAIL_TEST_LOG_KEY))
    const waitMs = mailTestWait(log.times, now)
    if (waitMs > 0) return NextResponse.json({ error: 'wait', waitMs, last: log.last }, { status: 429 })

    const missing = ['SMTP_HOST', 'SMTP_USER', 'SMTP_PASSWORD', 'EMAIL_FROM'].filter((k) => !process.env[k])
    const to = await magazineRecipients()
    const times = [...pruneTimes(log.times, now), now]
    const save = async (result: MailTestResult) => {
      await setSetting(MAIL_TEST_LOG_KEY, JSON.stringify({ times, last: result }))
      return result
    }
    if (missing.length || !to.length) {
      const result = await save({ at: now, ok: false, to: to.map(maskEmail).join(', '), detail: missing.length ? `Not set in Vercel: ${missing.join(', ')}` : 'No owner address found (MAGAZINE_EMAIL or an owner account)' })
      return NextResponse.json({ result })
    }

    const secret = process.env.SMTP_PASSWORD
    const transport = nodemailer.createTransport({
      host: process.env.SMTP_HOST, port: Number(process.env.SMTP_PORT) || 587, secure: process.env.SMTP_SECURE === 'true',
      auth: { user: process.env.SMTP_USER, pass: secret },
      connectionTimeout: 15000, greetingTimeout: 15000, socketTimeout: 20000,
    })
    const masked = to.map(maskEmail).join(', ')
    let result: MailTestResult
    try {
      const info = await transport.sendMail({
        from: process.env.EMAIL_FROM, to,
        subject: 'News Edition: test mail from Admin',
        text: `This is a test from Admin > Magazine on newsedition.in, sent ${new Date(now).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' })} IST by ${session.user.name || 'an admin'}.\n\nIf you can read this, the site's mail login works: the monthly magazine mail and the account mails (verify email, reset password) can go out.`,
      })
      const accepted = Array.isArray(info.accepted) ? info.accepted.length : 0
      result = { at: now, ok: accepted > 0, to: masked, detail: `${accepted ? 'Accepted' : 'Not accepted'} by the mail server: ${describeSmtpError({ response: info.response || '' }, secret)}` }
    } catch (error) {
      console.error('Mail test failed:', describeSmtpError(error, secret))
      result = { at: now, ok: false, to: masked, detail: describeSmtpError(error, secret) }
    } finally {
      transport.close()
    }
    return NextResponse.json({ result: await save(result) })
  } catch (error) {
    if (nextRedirect(error)) throw error
    console.error('Mail test error:', error)
    return NextResponse.json({ error: 'The test could not run' }, { status: 500 })
  }
}
