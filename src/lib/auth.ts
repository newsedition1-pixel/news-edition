import 'server-only'
import { betterAuth } from 'better-auth'
import { drizzleAdapter } from 'better-auth/adapters/drizzle'
import { admin } from 'better-auth/plugins'
import { adminAc, defaultAc, userAc } from 'better-auth/plugins/admin/access'
import { db } from '@/lib/db'
import * as schema from '@/lib/db/schema'
import { after } from 'next/server'
import { sendVerificationEmail, sendPasswordResetEmail } from '@/lib/email'
import { getSetting, setSetting } from '@/lib/settings'
import { parseResetLog, takeResetSlot, PASSWORD_RESET_LOG_KEY } from '@/lib/mail/check'

// Owner outranks admin, so it gets the full statement list — including
// `impersonate-admins`, which the built-in admin role deliberately lacks.
const ownerAc = defaultAc.newRole({
  user: ['create', 'list', 'set-role', 'ban', 'impersonate', 'impersonate-admins', 'delete', 'set-password', 'get', 'update'],
  session: ['list', 'revoke', 'delete'],
})

export const auth = betterAuth({
  database: drizzleAdapter(db, {
    provider: 'pg',
    schema: {
      user: schema.users,
      session: schema.sessions,
      account: schema.accounts,
      verification: schema.verifications,
    },
  }),
  secret: process.env.BETTER_AUTH_SECRET!,
  baseURL: process.env.BETTER_AUTH_URL || process.env.NEXT_PUBLIC_SITE_URL,

  emailAndPassword: {
    enabled: true,
    requireEmailVerification: false, // set true after configuring SMTP
    // Forgot-password page (1 Jan 2027, owner "Haan, dono banao"). better-auth answers the same whether or not the account
    // exists, keeps each link for 1 hour and deletes it once used. On top of its own limit (3 requests a minute per visitor),
    // one account gets at most 3 reset mails an hour; a failed send is logged, never shown to the visitor.
    resetPasswordTokenExpiresIn: 60 * 60,
    revokeSessionsOnPasswordReset: true,
    sendResetPassword: async ({ user, url }) => {
      try {
        const log = takeResetSlot(parseResetLog(await getSetting(PASSWORD_RESET_LOG_KEY)), user.id, Date.now())
        if (!log) {
          console.warn('Password reset mail skipped: 3 already sent this hour for one account')
          return
        }
        await setSetting(PASSWORD_RESET_LOG_KEY, JSON.stringify(log))
        await sendPasswordResetEmail(user.email, url)
      } catch (error) {
        console.error('Password reset mail failed:', error instanceof Error ? error.message.split('\n')[0] : error)
      }
    },
  },

  emailVerification: {
    sendVerificationEmail: async ({ user, url }) => {
      await sendVerificationEmail(user.email, url)
    },
    autoSignInAfterVerification: true,
  },

  socialProviders: {
    google: {
      clientId: process.env.GOOGLE_CLIENT_ID!,
      clientSecret: process.env.GOOGLE_CLIENT_SECRET!,
    },
  },

  plugins: [
    admin({
      adminRole: ['admin', 'owner'],
      defaultRole: 'user',
      // adminRole only decides who passes the admin gate; per-permission checks
      // look the role up here. Without an `owner` entry it resolves to no
      // permissions and every admin endpoint 403s for owners.
      roles: { owner: ownerAc, admin: adminAc, user: userAc },
    }),
  ],

  // Mails go out after the answer is sent, so a reset request takes as long for an unknown address as for a real one.
  advanced: {
    backgroundTasks: {
      handler: (promise: Promise<unknown>) => {
        try {
          after(promise)
        } catch {
          void promise
        }
      },
    },
  },

  session: {
    expiresIn: 60 * 60 * 24 * 7, // 7 days
    updateAge: 60 * 60 * 24,     // refresh daily
    cookieCache: {
      enabled: true,
      maxAge: 5 * 60,
    },
  },

  trustedOrigins: [
    process.env.NEXT_PUBLIC_SITE_URL || 'http://localhost:3000',
    'https://newsedition.in',
  ],
})

export type Auth = typeof auth
