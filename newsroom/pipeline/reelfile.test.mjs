import test from 'node:test'
import assert from 'node:assert/strict'
import { fileUrl } from './reelfile.mjs'

test('a Drive id and an approved package have an address', () => {
  assert.equal(fileUrl('1aB_cdefghijklmnopqrstuv-w'), 'https://drive.usercontent.google.com/download?id=1aB_cdefghijklmnopqrstuv-w&export=download&confirm=t')
  assert.equal(fileUrl('package:sonipat-thar.mp4', 'o/r'), 'https://raw.githubusercontent.com/o/r/package-files/sonipat-thar.mp4')
})

test('anything else is refused', () => {
  for (const f of ['', 'short', 'package:../x.mp4', 'package:a/b.mp4', 'package:x.mov', 'https://example.com/a.mp4', 'package:A.mp4']) assert.equal(fileUrl(f, 'o/r'), null)
})
