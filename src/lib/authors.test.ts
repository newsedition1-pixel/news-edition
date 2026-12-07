import { test } from 'node:test'
import assert from 'node:assert/strict'
import { isGenericAccountName, listNames, fallbackAuthorBio, STAFF_BYLINE } from './authors'
import { cleanName } from './seo'

test('generic account names are recognised', () => {
  for (const n of ['Admin', 'admin', ' ADMIN ', 'Administrator', 'Super Admin', 'webmaster']) assert.ok(isGenericAccountName(n), n)
  for (const n of ['Amit Gautam', 'Gaurav', 'News Edition Desk', 'Admin Singh', '']) assert.ok(!isGenericAccountName(n), n)
})

test('cleanName shows a generic account as the staff byline', () => {
  assert.equal(cleanName('Admin'), STAFF_BYLINE)
  assert.equal(cleanName('admin'), STAFF_BYLINE)
  assert.equal(cleanName('GAURAV'), 'Gaurav')
  assert.equal(cleanName('Amit Gautam'), 'Amit Gautam')
})

test('listNames joins with commas and "and"', () => {
  assert.equal(listNames([]), '')
  assert.equal(listNames(['India']), 'India')
  assert.equal(listNames(['India', 'Business']), 'India and Business')
  assert.equal(listNames(['India', 'Business', 'World']), 'India, Business and World')
})

test('fallbackAuthorBio states only role, count and sections', () => {
  assert.equal(
    fallbackAuthorBio({ name: 'Amit Gautam', roleLabel: 'Editor-in-Chief', total: 1412, topCategories: ['India', 'Business'] }),
    'Amit Gautam is the Editor-in-Chief of NewsEdition and has 1,412 published articles, mostly on India and Business.',
  )
  assert.equal(
    fallbackAuthorBio({ name: 'Sanjay Kumar', roleLabel: 'Editor', total: 1, topCategories: [] }),
    'Sanjay Kumar is an Editor at NewsEdition and has 1 published article.',
  )
  assert.equal(fallbackAuthorBio({ name: 'Rinki Gautam', roleLabel: 'Contributor', total: 0, topCategories: [] }), 'Rinki Gautam is a Contributor at NewsEdition.')
  assert.match(fallbackAuthorBio({ name: STAFF_BYLINE, roleLabel: 'Editor', total: 30, topCategories: ['India'] }), /^NewsEdition Staff is the byline .* \(30 published articles, mostly on India\)\.$/)
})

test('only the named staff account is Editor-in-Chief', async () => {
  const { authorRoleLabel } = await import('./seo')
  assert.equal(authorRoleLabel('admin', 'Amit Gautam'), 'Editor-in-Chief')
  assert.equal(authorRoleLabel('owner', ' amit  gautam '), 'Editor-in-Chief')
  assert.equal(authorRoleLabel('owner', 'Gaurav'), 'Editor')
  assert.equal(authorRoleLabel('owner', 'News Edition1'), 'Editor')
  assert.equal(authorRoleLabel('admin', 'Sanjay Kumar'), 'Editor')
  assert.equal(authorRoleLabel('user', 'Amit Gautam'), 'Contributor')
  assert.equal(authorRoleLabel(null), 'Contributor')
})
