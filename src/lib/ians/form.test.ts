import test from 'node:test'
import assert from 'node:assert/strict'
import { driveFileId, iansClipUrl, iansSlug, readIansForm } from './form'

const ID = '1AbCdEfGhIjKlMnOpQrStUvWxYz012345'

test('driveFileId reads Drive links and bare ids, refuses other sites', () => {
  assert.equal(driveFileId(`https://drive.google.com/file/d/${ID}/view?usp=sharing`), ID)
  assert.equal(driveFileId(`https://drive.google.com/open?id=${ID}`), ID)
  assert.equal(driveFileId(ID), ID)
  assert.equal(driveFileId(`https://evil.example/file/d/${ID}/view`), null)
  assert.equal(driveFileId('hello'), null)
})

test('iansSlug is a plain slug in IST', () => {
  assert.equal(iansSlug(new Date('2026-12-30T12:00:05Z')), 'ians-20261230-173005')
  assert.match(iansSlug(), /^[a-z0-9]+(?:-[a-z0-9]+)*$/)
})

test('readIansForm needs a Drive file and a Hindi headline, and writes a caption when none is given', () => {
  const r = readIansForm({ drive: ID, headline: 'कांग्रेस से गठबंधन पर अखिलेश यादव का बड़ा बयान' })
  assert.equal(r.ok, true)
  if (r.ok) assert.match(r.form.caption, /^कांग्रेस से गठबंधन.*\n\n#NewsEdition #HindiNews$/)
  assert.equal(readIansForm({ drive: ID, headline: 'Akhilesh big statement on alliance' }).ok, false)
  assert.equal(readIansForm({ drive: 'x', headline: 'कांग्रेस से गठबंधन पर अखिलेश यादव' }).ok, false)
})

test('iansClipUrl takes only clip files on the IANS video store', () => {
  const u = 'https://d2lnbwhcsmj8tp.cloudfront.net/videos/30122026_ed_shorts_parliament_akhilesh_yadav-raw.mp4'
  assert.equal(iansClipUrl(u), u)
  assert.equal(iansClipUrl('https://d2lnbwhcsmj8tp.cloudfront.net/other/x.mp4'), null)
  assert.equal(iansClipUrl('https://evil.cloudfront.net/videos/x.mp4'), null)
  assert.equal(iansClipUrl('http://d2lnbwhcsmj8tp.cloudfront.net/videos/x.mp4'), null)
  const r = readIansForm({ drive: u, headline: 'कांग्रेस से गठबंधन पर अखिलेश यादव का बड़ा बयान' })
  assert.equal(r.ok && r.form.file, u)
})
