import { test } from 'node:test'
import assert from 'node:assert/strict'
import { checkPayload, summarisePayload, verifyChallenge, webhookIds } from './whatsappWebhook'

const TOKEN = 'a'.repeat(32)

test('verifyChallenge echoes the challenge only for the right token', () => {
  const ok = new URLSearchParams({ 'hub.mode': 'subscribe', 'hub.verify_token': TOKEN, 'hub.challenge': '12345' })
  assert.equal(verifyChallenge(ok, TOKEN), '12345')
  const wrong = new URLSearchParams({ 'hub.mode': 'subscribe', 'hub.verify_token': 'b'.repeat(32), 'hub.challenge': '1' })
  assert.equal(verifyChallenge(wrong, TOKEN), null)
  const mode = new URLSearchParams({ 'hub.mode': 'other', 'hub.verify_token': TOKEN, 'hub.challenge': '1' })
  assert.equal(verifyChallenge(mode, TOKEN), null)
})

test('verifyChallenge refuses when no token or a short token is configured', () => {
  const p = new URLSearchParams({ 'hub.mode': 'subscribe', 'hub.verify_token': '', 'hub.challenge': '1' })
  assert.equal(verifyChallenge(p, undefined), null)
  assert.equal(verifyChallenge(p, ''), null)
  const short = new URLSearchParams({ 'hub.mode': 'subscribe', 'hub.verify_token': 'short', 'hub.challenge': '1' })
  assert.equal(verifyChallenge(short, 'short'), null)
})

test('webhookIds keeps numeric ids only', () => {
  assert.deepEqual(webhookIds(' 123456 ', '111111, abc, 222222'), { wabaId: '123456', phoneNumberIds: ['111111', '222222'] })
  assert.deepEqual(webhookIds(undefined, undefined), { wabaId: null, phoneNumberIds: [] })
})

const msg = (waba: string, phone: string) => ({
  object: 'whatsapp_business_account',
  entry: [
    {
      id: waba,
      changes: [
        {
          field: 'messages',
          value: {
            metadata: { phone_number_id: phone, display_phone_number: '917400000000' },
            contacts: [{ wa_id: '919999999999', profile: { name: 'Reader' } }],
            messages: [{ from: '919999999999', id: 'wamid.X', type: 'text', text: { body: 'START news alerts' } }],
          },
        },
      ],
    },
  ],
})

test('checkPayload accepts any well-formed payload while the IDs are not set, and reports them', () => {
  const r = checkPayload(msg('555555', '777777'), webhookIds(undefined, undefined))
  assert.deepEqual(r, { ok: true, learning: true, wabaIds: ['555555'], phoneNumberIds: ['777777'] })
})

test('checkPayload enforces the configured WABA and phone number', () => {
  const ids = webhookIds('555555', '777777')
  assert.equal(checkPayload(msg('555555', '777777'), ids).ok, true)
  assert.deepEqual(checkPayload(msg('999999', '777777'), ids), { ok: false, reason: 'unknown WhatsApp account' })
  assert.deepEqual(checkPayload(msg('555555', '888888'), ids), { ok: false, reason: 'unknown phone number' })
})

test('checkPayload lets management events through without a phone number id', () => {
  const body = { object: 'whatsapp_business_account', entry: [{ id: '555555', changes: [{ field: 'message_template_status_update', value: { event: 'APPROVED' } }] }] }
  assert.equal(checkPayload(body, webhookIds('555555', '777777')).ok, true)
})

test('checkPayload refuses other shapes', () => {
  const ids = webhookIds(undefined, undefined)
  assert.equal(checkPayload(null, ids).ok, false)
  assert.equal(checkPayload({ object: 'page', entry: [] }, ids).ok, false)
  assert.equal(checkPayload({ object: 'whatsapp_business_account', entry: [] }, ids).ok, false)
  assert.equal(checkPayload({ object: 'whatsapp_business_account', entry: [{ id: '1', changes: [{ field: 'messages', value: {} }] }] }, ids).ok, false)
})

test('summarisePayload logs types and ids, never numbers, names or text', () => {
  const lines = summarisePayload(msg('555555', '777777'))
  assert.deepEqual(lines, ['message text wamid.X'])
  const joined = lines.join(' ')
  assert.ok(!joined.includes('919999999999'))
  assert.ok(!joined.includes('Reader'))
  assert.ok(!joined.includes('START'))
})
