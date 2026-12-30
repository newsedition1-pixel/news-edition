import test from 'node:test'
import assert from 'node:assert/strict'
import { iansShorts } from './channelShortsPure'

const item = (id: string, title: string, description: string, publishedAt: string) => ({ snippet: { title, description, publishedAt, resourceId: { videoId: id } } })

test('only marked Shorts, newest first, without hashtags', () => {
  const raw = {
    items: [
      item('aaaaaaaaaaa', 'अखिलेश यादव: “x” #Shorts', 'a\n\nRef: 0123456789', '2026-12-30T10:00:00Z'),
      item('bbbbbbbbbbb', 'Quote card', 'no mark', '2026-12-30T11:00:00Z'),
      item('ccccccccccc', 'आज UP में क्या हुआ: x? #Shorts', 'b\n\nPkg: 2026-12-30-roundup-21\nRef: abcdefabcd', '2026-12-30T16:00:00Z'),
      item('bad', 'x', 'Ref: 0123456789', '2026-12-30T12:00:00Z'),
    ],
  }
  const out = iansShorts(raw)
  assert.deepEqual(out.map((s) => s.id), ['ccccccccccc', 'aaaaaaaaaaa'])
  assert.equal(out[1].title, 'अखिलेश यादव: “x”')
  assert.equal(iansShorts(null).length, 0)
})
