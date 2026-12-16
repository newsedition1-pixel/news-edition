import { test } from 'node:test'
import assert from 'node:assert/strict'
import { distinctiveTokens, findSameStory, stemSimilarity, wordStem } from './dedupe'

const nvidia = {
  title: 'Jensen Huang returns to Taiwan as Nvidia expands supplier base',
  excerpt: 'Nvidia chief executive Jensen Huang arrived in Taipei on Sunday to meet suppliers, his third visit this year.',
  tags: ['Nvidia', 'Jensen Huang', 'Taiwan'],
}

test('a new publisher headline of a story we already wrote is caught', () => {
  assert.equal(findSameStory({ titles: ["Nvidia's Jensen Huang heads back to Taiwan to meet chip suppliers"] }, [nvidia]), nvidia)
  const dowry = {
    title: 'Delhi Police constable suspended after dowry car demand video surfaces',
    excerpt: 'Constable Kuldeep was suspended after a video showed him demanding a car as dowry, police said.',
  }
  assert.equal(findSameStory({ titles: ['Kuldeep, Delhi constable, suspended over dowry car demand'] }, [dowry]), dowry)
  const cop = { title: 'COP31 talks collapse without deal on climate finance', excerpt: 'The COP31 climate summit in Antalya ended without agreement on finance.' }
  assert.equal(findSameStory({ titles: ['Climate finance deal elusive as COP31 ends in Antalya'] }, [cop]), cop)
})

test('different stories that share a company or a place are not blocked', () => {
  assert.equal(findSameStory({ titles: ['Nvidia shares fall 4% after export curbs on AI chips to China'] }, [nvidia]), null)
  const haryana = { title: 'Haryana CM Saini urges stronger local governance for better services', excerpt: 'Chief Minister Nayab Singh Saini asked panchayats to improve services.' }
  assert.equal(findSameStory({ titles: ['Haryana announces new sugarcane price for farmers'] }, [haryana]), null)
  assert.equal(findSameStory({ titles: ['Delhi Police arrest two in Rohini robbery case'] }, [{ title: 'Delhi Police constable suspended over dowry demand' }]), null)
})

test('generic words do not count', () => {
  assert.deepEqual(distinctiveTokens('India government police minister'), [])
  assert.ok(distinctiveTokens('Nvidia Jensen Huang').includes('huang'))
  assert.equal(findSameStory({ titles: [] }, [nvidia]), null)
  assert.equal(findSameStory({ titles: ['Anything'] }, []), null)
})

test('word forms count as the same word (16 Dec 2026)', () => {
  assert.equal(wordStem('flights'), wordStem('flight'))
  assert.equal(wordStem('cancelled'), 'cancel')
  assert.equal(wordStem('cancellations'), 'cancel')
  assert.equal(wordStem('cancels'), 'cancel')
  assert.equal(wordStem('cities'), 'city')
  assert.equal(wordStem('2026'), '2026')
  assert.equal(wordStem('union'), 'union')
  assert.ok(stemSimilarity('IndiGo cancels flights after outage', 'IndiGo outage: flight cancelled') >= 0.45)
})

test('a publisher headline that only changes word forms is caught', () => {
  const own = { title: 'IndiGo outage triggers mass flight cancellations and chaos at airports', excerpt: 'A major IndiGo outage caused 281 flight cancellations and left passengers stranded at key airports.', tags: ['IndiGo'] }
  assert.ok(findSameStory({ titles: ['IndiGo outage: flights cancelled, passengers stranded at airports'] }, [own]))
  // A different airline story is still not blocked.
  assert.equal(findSameStory({ titles: ['Air India orders 100 more Airbus jets'] }, [own]), null)
})
