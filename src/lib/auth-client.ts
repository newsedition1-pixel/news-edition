'use client'
import { createAuthClient } from 'better-auth/react'
import { adminClient } from 'better-auth/client/plugins'

export const authClient = createAuthClient({
  baseURL: process.env.NEXT_PUBLIC_SITE_URL || 'http://localhost:3000',
  plugins: [adminClient()],
})

export const {
  signIn,
  signOut,
  signUp,
  useSession,
  getSession,
  sendVerificationEmail,
  resetPassword,
  requestPasswordReset,
  verifyEmail,
} = authClient
