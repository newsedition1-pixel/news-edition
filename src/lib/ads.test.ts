import test from 'node:test'
import assert from 'node:assert/strict'
import {
  adsTxtBody, adsenseClient, adsenseScriptSrc, configuredPublisherId, normalisePublisherId,
  normaliseSlotId, configuredSlotId, splitAfterParagraph,
} from './ads'

test('normalisePublisherId accepts pub- and ca-pub- forms and trims', () => {
  assert.equal(normalisePublisherId('pub-1234567890123456'), 'pub-1234567890123456')
  assert.equal(normalisePublisherId('ca-pub-1234567890123456'), 'pub-1234567890123456')
  assert.equal(normalisePublisherId('  "ca-pub-1234567890123456"  '), 'pub-1234567890123456')
  assert.equal(normalisePublisherId('CA-PUB-1234567890123456'), 'pub-1234567890123456')
})

test('normalisePublisherId rejects anything that is not 16 digits', () => {
  assert.equal(normalisePublisherId(undefined), null)
  assert.equal(normalisePublisherId(''), null)
  assert.equal(normalisePublisherId('pub-123'), null)
  assert.equal(normalisePublisherId('pub-12345678901234567'), null)
  assert.equal(normalisePublisherId('pub-123456789012345a'), null)
  assert.equal(normalisePublisherId('ca-app-pub-1234567890123456'), null)
  assert.equal(normalisePublisherId('pub-0000000000000000, DIRECT'), null)
})

test('ads.txt line has the exact AdSense format and ends with one newline', () => {
  const body = adsTxtBody('pub-1234567890123456')
  assert.equal(body, 'google.com, pub-1234567890123456, DIRECT, f08c47fec0942fa0\n')
  assert.ok(!body.includes('ca-'))
})

test('client and script URL use the ca- prefix', () => {
  assert.equal(adsenseClient('pub-1234567890123456'), 'ca-pub-1234567890123456')
  assert.equal(adsenseClient(null), null)
  assert.equal(
    adsenseScriptSrc('pub-1234567890123456'),
    'https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=ca-pub-1234567890123456',
  )
})

test('configuredPublisherId reads ADSENSE_PUBLISHER_ID and ignores bad values', () => {
  assert.equal(configuredPublisherId({}), null)
  assert.equal(configuredPublisherId({ ADSENSE_PUBLISHER_ID: 'nope' }), null)
  assert.equal(configuredPublisherId({ ADSENSE_PUBLISHER_ID: 'ca-pub-1234567890123456' }), 'pub-1234567890123456')
})

test('normaliseSlotId accepts digit slot IDs and rejects the rest', () => {
  assert.equal(normaliseSlotId('1234567890'), '1234567890')
  assert.equal(normaliseSlotId(' "1234567890" '), '1234567890')
  assert.equal(normaliseSlotId(''), null)
  assert.equal(normaliseSlotId(undefined), null)
  assert.equal(normaliseSlotId('12ab567890'), null)
  assert.equal(normaliseSlotId('123'), null)
})

test('configuredSlotId needs both a publisher ID and a valid slot', () => {
  const pub = 'pub-1234567890123456'
  assert.equal(configuredSlotId('inArticle', { ADSENSE_PUBLISHER_ID: pub, ADSENSE_SLOT_IN_ARTICLE: '1234567890' }), '1234567890')
  assert.equal(configuredSlotId('inArticle', { ADSENSE_SLOT_IN_ARTICLE: '1234567890' }), null)
  assert.equal(configuredSlotId('sidebar', { ADSENSE_PUBLISHER_ID: pub, ADSENSE_SLOT_IN_ARTICLE: '1234567890' }), null)
  assert.equal(configuredSlotId('afterArticle', { ADSENSE_PUBLISHER_ID: pub, ADSENSE_SLOT_AFTER_ARTICLE: 'x' }), null)
})

test('splitAfterParagraph cuts after the Nth paragraph only when the article is long enough', () => {
  const html = '<p>a</p><p>b</p><ul><li>c</li></ul><p>d</p><p>e</p>'
  assert.deepEqual(splitAfterParagraph(html), ['<p>a</p><p>b</p>', '<ul><li>c</li></ul><p>d</p><p>e</p>'])
  assert.equal(splitAfterParagraph('<p>a</p><p>b</p><p>c</p>'), null)
  assert.equal(splitAfterParagraph(''), null)
  assert.deepEqual(splitAfterParagraph('<p>a</P ><p>b</p><p>c</p><p>d</p>', 1), ['<p>a</P >', '<p>b</p><p>c</p><p>d</p>'])
})
