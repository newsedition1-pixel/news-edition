import test from 'node:test'
import assert from 'node:assert/strict'
import { CATEGORIES, categoryFromDescription, categoryTags, clipCategory, isIansShort, playlistsOn, uploadCategory, withEntertainment } from './category.mjs'
import { fieldText, marker, readClip, ytDescription } from './pick.mjs'

test('category from Hindi headlines', () => {
  assert.equal(clipCategory({ title: 'टीम इंडिया की जीत पर कप्तान रोहित शर्मा बोले, गेंदबाजों ने कमाल किया' }), 'sports')
  assert.equal(clipCategory({ title: 'बिग बॉस विजेता ने कहा, फैंस का प्यार सबसे बड़ा' }), 'entertainment')
  assert.equal(clipCategory({ title: 'अभिनेत्री आलिया भट्ट की नई फिल्म का ट्रेलर रिलीज' }), 'entertainment')
  assert.equal(clipCategory({ title: 'सपा-कांग्रेस गठबंधन पर अखिलेश यादव बोले, सीटों पर बात जारी है' }), 'politics')
  assert.equal(clipCategory({ title: 'दिल्ली में घना कोहरा, कई ट्रेनें देरी से चल रहीं' }), null)
})

test('IANS headlines of 31 Dec 2026', () => {
  assert.equal(clipCategory({ title: 'एयरपोर्ट पर Nia Sharma ने दिखाया फिटनेस स्वैग' }), 'entertainment')
  assert.equal(clipCategory({ title: 'एयरपोर्ट पर दिखा Shirley Setia का क्यूट अंदाज' }), 'entertainment')
  assert.equal(clipCategory({ title: 'वाइफ प्रियंका के साथ कपल गोल देते दिखे Kiku Sharda' }), 'entertainment')
  assert.equal(clipCategory({ title: '‘सिर्फ तिलक लगाने से कोई नहीं मानेगा’, आजम खान के बयान पर केशव मौर्य का पलटवार' }), 'politics')
  assert.equal(clipCategory({ title: 'भारी बर्फबारी से ठिठुरा बारामूला! कड़ाके की ठंड से जनजीवन प्रभावित' }), null)
  assert.equal(clipCategory({ title: 'New Year 2027 से पहले रंग-बिरंगी रोशनी से जगमगाई रामनगरी अयोध्या' }), null)
  assert.equal(clipCategory({ title: 'महराजगंज में हाईवोल्टेज ड्रामा! मोबाइल टावर पर चढ़ी लड़की' }), null)
})

test('a political leader on a cricketer is politics (the speaker decides)', () => {
  assert.equal(clipCategory({ title: 'इमरान मसूद बोले, क्या मोहम्मद शमी कोई डोनाल्ड ट्रंप हैं' }), 'politics')
  assert.equal(clipCategory({ title: 'मोहम्मद शमी ने कहा, टीम में वापसी के लिए मेहनत कर रहा हूं' }), 'sports')
})

test('wire fields win when they name one category', () => {
  assert.equal(clipCategory({ title: 'मुंबई में कार्यक्रम के दौरान बोले', fields: 'Entertainment | short_videos' }), 'entertainment')
  assert.equal(clipCategory({ title: 'अखिलेश यादव बोले, हम जीतेंगे', fields: 'Sports' }), 'sports')
  assert.equal(clipCategory({ title: 'दिल्ली में घना कोहरा', fields: 'short_videos' }), null)
})

test('fieldText reads tag / keyword / category fields in any shape', () => {
  const item = { title: 'x', tags: [{ name: 'short_videos' }, { name: 'Sports' }], keywords: 'cricket, india', meta: { category: { title: 'खेल' } }, thumbnail: 'https://x/y.jpg' }
  const f = fieldText(item)
  assert.match(f, /short_videos/)
  assert.match(f, /Sports/)
  assert.match(f, /cricket, india/)
  assert.match(f, /खेल/)
  assert.ok(!/https/.test(f))
  const clip = readClip({ title: 'टीम इंडिया की जीत पर कप्तान बोले, शानदार खेल', tags: ['Sports'], video_preview: 'videos_watermark/31122026_sp_shorts_team.mp4' })
  assert.equal(clip.fields, 'Sports')
})

test('description tags, and reading them back', () => {
  const d = ytDescription('टीम इंडिया की जीत पर कप्तान रोहित शर्मा बोले, गेंदबाजों ने कमाल किया', 'clip9', categoryTags('sports'))
  assert.match(d, /#खेल #Sports #Shorts/)
  assert.match(d, /\n\nRef: [0-9a-f]{10}$/)
  assert.ok(!/IANS/i.test(d))
  assert.equal(categoryFromDescription(d), 'sports')
  assert.equal(categoryFromDescription(ytDescription('दिल्ली में घना कोहरा, ट्रेनें लेट', 'c')), null)
  assert.equal(categoryTags(null), '')
  assert.ok(isIansShort(d))
  assert.ok(!isIansShort('कोई और वीडियो #Shorts'))
})

test('uploads on the channel: only IANS Shorts get a category', () => {
  assert.equal(uploadCategory({ title: 'अखिलेश यादव: “बिना क्लाइमेक्स के ऐंड नहीं होता” #Shorts', description: `“…”\n\n${marker('a')}` }), 'politics')
  assert.equal(uploadCategory({ title: 'अखिलेश यादव: “बिना क्लाइमेक्स के ऐंड नहीं होता” #Shorts', description: 'statement card, no ref' }), null)
  assert.equal(uploadCategory({ title: 'कुछ भी', description: `#मनोरंजन #Entertainment\n\n${marker('b')}` }), 'entertainment')
})

test('three playlists with Hindi titles, and the off switch', () => {
  assert.deepEqual(Object.keys(CATEGORIES), ['entertainment', 'sports', 'politics'])
  for (const c of Object.values(CATEGORIES)) assert.match(c.title, /\| NewsEdition$/)
  assert.equal(playlistsOn({}), true)
  assert.equal(playlistsOn({ IANS_PLAYLISTS: 'off' }), false)
})

test('one entertainment clip comes first every second hour from 12 to 5 PM IST, at most three a day', () => {
  const T = (h, m = 30) => Date.parse(`2027-01-02T${String(h).padStart(2, '0')}:${m}:00+05:30`)
  const up = { title: 'लखनऊ में अखिलेश यादव बोले, सरकार जवाब दे', at: T(13) }
  const old = { title: 'एयरपोर्ट पर Nia Sharma ने दिखाया फिटनेस स्वैग', at: T(11) }
  const star = { title: 'एयरपोर्ट पर दिखा Shirley Setia का क्यूट अंदाज', at: T(12) }
  const clips = [up, old, star]
  const film = (h) => ({ snippet: { title: 'बिग बॉस विजेता की पार्टी', description: `x\n\n#मनोरंजन #Entertainment\n\n${marker('c' + h)}`, publishedAt: new Date(T(h)).toISOString() } })
  assert.equal(withEntertainment(clips, [], T(14), {})[0], star)
  assert.equal(withEntertainment(clips, [], T(14), {}).length, 3)
  assert.deepEqual(withEntertainment(clips, [], T(9), {}), clips) // morning: normal order
  assert.deepEqual(withEntertainment(clips, [film(13)], T(14), {}), clips) // one went an hour ago
  assert.equal(withEntertainment(clips, [film(12)], T(14), {})[0], star)
  assert.deepEqual(withEntertainment(clips, [film(8), film(9), film(10)], T(14), {}), clips) // three already
  assert.deepEqual(withEntertainment(clips, [], T(14), { IANS_MIX: 'off' }), clips)
  const breaking = [{ ...up, breaking: true }, star]
  assert.deepEqual(withEntertainment(breaking, [], T(14), {}), breaking)
  assert.deepEqual(withEntertainment([up], [], T(14), {}), [up])
})
