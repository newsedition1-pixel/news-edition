import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  normaliseChannelUrl,
  normaliseWhatsAppNumber,
  optInChatUrl,
  whatsappConfig,
  WHATSAPP_OPT_IN_TEXT,
} from './whatsapp'

test('channel link: accepts what WhatsApp shares, canonicalised', () => {
  const want = 'https://whatsapp.com/channel/0029Va9Nd5g90x2wlRQ4dB2G'
  assert.equal(normaliseChannelUrl('https://whatsapp.com/channel/0029Va9Nd5g90x2wlRQ4dB2G'), want)
  assert.equal(normaliseChannelUrl(' "https://www.whatsapp.com/channel/0029Va9Nd5g90x2wlRQ4dB2G?lang=en" '), want)
  assert.equal(normaliseChannelUrl('https://whatsapp.com/channel/0029Va9Nd5g90x2wlRQ4dB2G/'), want)
})

test('channel link: rejects anything else', () => {
  for (const bad of [
    undefined,
    '',
    'whatsapp.com/channel/0029Va9Nd5g90x2wlRQ4dB2G',
    'http://whatsapp.com/channel/0029Va9Nd5g90x2wlRQ4dB2G',
    'https://evil.com/channel/0029Va9Nd5g90x2wlRQ4dB2G',
    'https://whatsapp.com.evil.com/channel/0029Va9Nd5g90x2wlRQ4dB2G',
    'https://whatsapp.com/channels',
    'https://whatsapp.com/channel/abc',
    'https://chat.whatsapp.com/ABCDEFGHIJKLMNOP',
    'https://whatsapp.com/channel/0029Va9Nd5g90x2wlRQ4dB2G/extra',
  ]) {
    assert.equal(normaliseChannelUrl(bad), null, String(bad))
  }
})

test('number: international forms and bare Indian mobiles', () => {
  assert.equal(normaliseWhatsAppNumber('+91 98765 43210'), '919876543210')
  assert.equal(normaliseWhatsAppNumber('91-9876543210'), '919876543210')
  assert.equal(normaliseWhatsAppNumber('0091 9876543210'), '919876543210')
  assert.equal(normaliseWhatsAppNumber('9876543210'), '919876543210')
  assert.equal(normaliseWhatsAppNumber('+1 (415) 555-0100'), '14155550100')
})

test('number: rejects junk', () => {
  for (const bad of [undefined, '', 'abc', '12345', '09876543210', '+91 98765 4321x', '1234567890123456']) {
    assert.equal(normaliseWhatsAppNumber(bad), null, String(bad))
  }
})

test('chat link types the opt-in text but never sends it', () => {
  assert.equal(optInChatUrl('919876543210'), 'https://wa.me/919876543210?text=START%20news%20alerts')
  assert.equal(WHATSAPP_OPT_IN_TEXT, 'START news alerts')
})

test('config: each button only when its value is valid', () => {
  assert.deepEqual(whatsappConfig({}), { channelUrl: null, chatUrl: null })
  assert.deepEqual(
    whatsappConfig({ WHATSAPP_CHANNEL_URL: 'https://whatsapp.com/channel/0029Va9Nd5g90x2wlRQ4dB2G', WHATSAPP_NUMBER: 'oops' }),
    { channelUrl: 'https://whatsapp.com/channel/0029Va9Nd5g90x2wlRQ4dB2G', chatUrl: null },
  )
  assert.deepEqual(whatsappConfig({ WHATSAPP_NUMBER: '9876543210' }), {
    channelUrl: null,
    chatUrl: 'https://wa.me/919876543210?text=START%20news%20alerts',
  })
})
