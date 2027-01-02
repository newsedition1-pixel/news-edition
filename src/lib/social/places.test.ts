import { test } from 'node:test'
import assert from 'node:assert/strict'
import { correctedPlaces, hindiPlaceSlips, placeSlips } from './places'

const right = (line: string) => placeSlips(line).map((s) => s.right)

test('a misspelled Indian place is found, whatever the reports say', () => {
  assert.deepEqual(placeSlips('Andhra Pradeh: 7 pilgrims were burnt to death in a car-truck collision.'), [{ wrong: 'Pradeh', right: 'Pradesh' }])
  assert.deepEqual(right('Gorez Valley avalanches leave 72 people dead.'), ['Gurez'])
  assert.deepEqual(right('A bus fell into a gorge in Utarakhand, killing 5.'), ['Uttarakhand'])
  assert.deepEqual(right('Two people died in Kerela floods.'), ['Kerala'])
})

test('right spellings, other real names and people are left alone', () => {
  for (const line of [
    'Andhra Pradesh: 7 pilgrims were burnt to death.', 'Three killed in Gujrat, Pakistan.', 'Mohammed Shami returns to the Bengal squad.', 'India and Belgium sign a pact.',
    'Police arrest Suraj Kumar in Surat.', 'Punjabi singer held in Kanpur.', 'Bashar al-Assad leaves Damascus.', 'Keralam hospital reports a fire.', 'Bidar and Raigarh get rain.',
    'Minister Ajay Haryani resigns.',
  ])
    assert.deepEqual(placeSlips(line), [], line)
})

test('a right spelling may stand in a line although the report misspells it', () => {
  assert.equal(correctedPlaces('7 Pilgrims Charred To Death In Car-Truck Collision In Andhra Pradeh'), 'Pradesh')
  assert.equal(correctedPlaces('7 pilgrims charred to death in Andhra Pradesh'), '')
})

test('the Hindi line must spell the place its English line names', () => {
  assert.deepEqual(hindiPlaceSlips('Andhra Pradesh: 7 pilgrims died.', 'आंध्र प्रादेह में कार और ट्रक की टक्कर में 7 श्रद्धालुओं की मौत'), [{ wrong: 'आंध्र प्रादेह', right: 'आंध्र प्रदेश' }])
  assert.equal(hindiPlaceSlips('Gurez Valley avalanches leave 72 dead.', 'गोरेज घाटी में हिमस्खलन से 72 लोगों की मौत')[0]?.right, 'गुरेज')
  for (const [en, hi] of [
    ['Gurez Valley avalanches leave 72 dead.', 'गुरेज़ घाटी में हिमस्खलन से 72 लोगों की मौत'],
    ['Uttar Pradesh: the vote is on Monday.', 'यूपी में सोमवार को मतदान होगा'],
    ['Delhi and Chandigarh shut schools.', 'दिल्ली और चंडीगढ़ में स्कूल बंद'],
    ['A court in Lucknow sent him to jail.', 'अदालत ने उसे जेल भेज दिया'],
    ['Jammu and Kashmir: 5 rescued.', 'जम्मू-कश्मीर में 5 लोग बचाए गए'],
  ])
    assert.deepEqual(hindiPlaceSlips(en, hi), [], hi)
})
