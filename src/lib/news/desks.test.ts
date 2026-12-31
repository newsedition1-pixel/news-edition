import { test } from 'node:test'
import assert from 'node:assert/strict'
import { alternativeCategories, bylineAfterMove, categoryScores, classifyStory, deskForSlug, lastActivity, normalizeName, pickAuthorId, refileCategory, rotationOrder, DESKS, SCHEDULE_SLUGS } from './desks'

test('every scheduled category has exactly one desk', () => {
  for (const slug of SCHEDULE_SLUGS) assert.ok(deskForSlug(slug), slug)
  const all = DESKS.flatMap((d) => d.slugs)
  assert.equal(new Set(all).size, all.length)
  assert.deepEqual([...all].sort(), [...SCHEDULE_SLUGS].sort())
})

test('owner decision: author per category', () => {
  assert.equal(deskForSlug('india')?.authorName, 'Amit Gautam')
  assert.equal(deskForSlug('business')?.authorName, 'Amit Gautam')
  assert.equal(deskForSlug('world')?.authorName, 'News Edition Desk')
  assert.equal(deskForSlug('politics')?.authorName, 'News Edition Desk')
  assert.equal(deskForSlug('state')?.authorName, 'Sanjay Kumar')
  assert.equal(deskForSlug('governance')?.authorName, 'Sanjay Kumar')
  assert.equal(deskForSlug('entertainment')?.authorName, 'Rinki Gautam')
  // 24 Nov 2026: the new Sports and Technology categories are published under Gaurav.
  assert.equal(deskForSlug('sports')?.authorName, 'Gaurav')
  assert.equal(deskForSlug('technology')?.authorName, 'Gaurav')
  assert.equal(deskForSlug('lifestyle'), null)
})

test('Gaurav is the account named Gaurav, never Gaurav Kumar', () => {
  const rows = [
    { id: 'gaurav', name: 'GAURAV', role: 'owner', banned: false, createdAt: '2026-05-01' },
    { id: 'gaurav-kumar', name: 'Gaurav Kumar', role: 'admin', banned: false, createdAt: '2026-04-01' },
  ]
  assert.equal(pickAuthorId(rows, 'Gaurav'), 'gaurav')
  assert.equal(pickAuthorId(rows, 'Gaurav Kumar'), 'gaurav-kumar')
  // With only "Gaurav Kumar" on the site there is no fallback to him: the two categories are skipped and the admin card says why.
  assert.equal(pickAuthorId([rows[1]], 'Gaurav'), null)
})

test('author lookup ignores case, prefers owner, never uses banned accounts', () => {
  const rows = [
    { id: 'new', name: 'Amit Gautam', role: 'user', banned: false, createdAt: '2026-02-01' },
    { id: 'old-admin', name: 'amit  gautam', role: 'admin', banned: false, createdAt: '2025-01-01' },
    { id: 'owner', name: 'Amit Gautam', role: 'owner', banned: false, createdAt: '2025-06-01' },
    { id: 'banned-owner', name: 'Amit Gautam', role: 'owner', banned: true, createdAt: '2024-01-01' },
    { id: 'desk', name: 'News Edition Desk', role: 'admin', banned: null, createdAt: '2025-01-01' },
  ]
  assert.equal(pickAuthorId(rows, 'Amit Gautam'), 'owner')
  assert.equal(pickAuthorId(rows, 'news edition desk'), 'desk')
  assert.equal(pickAuthorId(rows, 'Rinki Gautam'), null)
  assert.equal(normalizeName('  Sanjay   Kumar '), 'sanjay kumar')
  // Same role: the oldest account wins.
  assert.equal(
    pickAuthorId([{ id: 'b', name: 'X', role: 'user', banned: false, createdAt: '2026-01-01' }, { id: 'a', name: 'X', role: 'user', banned: false, createdAt: '2025-01-01' }], 'x'),
    'a'
  )
})

test('stories are sorted into categories', () => {
  assert.equal(classifyStory({ title: 'Sensex jumps 400 points as RBI holds rates', publisherKeys: ['the-hindu'] }), 'business')
  assert.equal(classifyStory({ title: 'Bollywood actor announces new film, trailer out tomorrow' }), 'entertainment')
  assert.equal(classifyStory({ title: 'Gurugram residents face waterlogging after heavy rain' }), 'haryana-news')
  assert.equal(classifyStory({ title: 'Cabinet approves new pension scheme guidelines', summary: 'The ministry issued a notification.' }), 'governance')
  assert.equal(classifyStory({ title: 'Opposition walks out of Lok Sabha over election bill', publisherKeys: ['ndtv'] }), 'politics')
  assert.equal(classifyStory({ title: 'Russia and Ukraine hold talks in Istanbul', publisherKeys: ['bbc', 'al-jazeera'] }), 'world')
  assert.equal(classifyStory({ title: 'Heavy rain lashes the region' }), 'india')
  assert.equal(classifyStory({ title: 'Quiet day in the capital', publisherKeys: ['bbc'] }), 'world')
  // A foreign-only story that mentions the market is still world news.
  assert.equal(classifyStory({ title: 'Wall Street markets slide as investors fear tariffs', publisherKeys: ['bbc'] }), 'world')
})

test('sports and technology stories are sorted into their own categories', () => {
  assert.equal(classifyStory({ title: 'India beat Australia in third T20I to level the series' }), 'sports')
  assert.equal(classifyStory({ title: 'IPL auction: franchises spend big on uncapped players' }), 'sports')
  assert.equal(classifyStory({ title: 'Verstappen wins the Las Vegas Grand Prix' }), 'sports')
  assert.equal(classifyStory({ title: 'Gukesh and Sindarov begin the World Chess Championship' }), 'sports')
  assert.equal(classifyStory({ title: 'Haryana wrestler wins gold at the Asian Games' }), 'sports')
  assert.equal(classifyStory({ title: 'Google to invest $15 billion in an AI data centre in Visakhapatnam' }), 'technology')
  assert.equal(classifyStory({ title: 'US imposes new licence rules on AI chip exports to China' }), 'technology')
  assert.equal(classifyStory({ title: 'Apple shares fall after iPhone sales disappoint' }), 'technology')
  // A story with a stronger hit elsewhere stays there.
  assert.equal(classifyStory({ title: 'Cricketer joins BJP ahead of elections' }), 'politics')
  assert.equal(classifyStory({ title: 'Sensex jumps 400 points as RBI holds rates' }), 'business')
})

test('"AI" followed by a number is an Air India flight code, not artificial intelligence', () => {
  assert.equal(classifyStory({ title: 'Air India AI-171 crash: probe report submitted' }), 'india')
  assert.equal(classifyStory({ title: 'Air India AI 171 inquiry hearing resumes' }), 'india')
  assert.equal(classifyStory({ title: 'New AI tools help farmers predict the monsoon' }), 'technology')
})

test('BBC / Al Jazeera-only sports and technology stories keep their own desk; other foreign stories are still world', () => {
  assert.equal(classifyStory({ title: 'Liverpool beat Manchester United in a Premier League thriller', publisherKeys: ['bbc'] }), 'sports')
  assert.equal(classifyStory({ title: 'Nvidia unveils a new AI chip', publisherKeys: ['bbc', 'al-jazeera'] }), 'technology')
  assert.equal(classifyStory({ title: 'Wall Street markets slide as investors fear tariffs', publisherKeys: ['bbc'] }), 'world')
  // Once an Indian publisher also carries it, the plain keyword result applies.
  assert.equal(classifyStory({ title: 'Liverpool beat Manchester United in a Premier League thriller', publisherKeys: ['bbc', 'the-hindu'] }), 'sports')
})

test('rotation: never-published first, then oldest, ties in fixed order', () => {
  const order = rotationOrder({ india: 300, business: null, world: 100, politics: 100, entertainment: null })
  assert.deepEqual(order, ['business', 'entertainment', 'world', 'politics', 'india'])
  assert.deepEqual(rotationOrder({ india: 5, world: 1 }), ['world', 'india'])
  assert.deepEqual(rotationOrder({}), [])
  // A new category nothing was ever published in goes first.
  assert.deepEqual(rotationOrder({ india: 300, sports: null, technology: null, world: 100 }), ['sports', 'technology', 'world', 'india'])
})

test('a category that was only tried goes behind the ones that were not', () => {
  const published = { india: 100, business: null, world: 50, state: null }
  const tried = { state: 500, world: 20 }
  const last = lastActivity(published, tried)
  assert.deepEqual(last, { india: 100, business: null, world: 50, state: 500 })
  // business was never tried: first. Then world (50), india (100), and state (just tried) last.
  assert.deepEqual(rotationOrder(last), ['business', 'world', 'india', 'state'])
})

const HARYANA_STORY = { title: 'Gurugram residents protest as waterlogging returns', summary: 'The Haryana government has asked the district collector for a report.' }

test('categoryScores ranks every category with a keyword hit, best first', () => {
  const scores = categoryScores(HARYANA_STORY)
  assert.deepEqual(scores.map((x) => x.slug), ['haryana-news', 'state', 'governance'])
  assert.ok(scores.every((x) => x.score > 0))
  assert.deepEqual(categoryScores({ title: 'Quiet morning', summary: '' }), [])
})

test('alternativeCategories lists the other fitting categories, never the chosen one', () => {
  assert.equal(classifyStory(HARYANA_STORY), 'haryana-news')
  // Since 16 Dec 2026 only categories named in the headline are offered: here State and Governance are only in the summary.
  assert.deepEqual(alternativeCategories(HARYANA_STORY), [])
  const headline = { title: 'Gurugram waterlogging: Haryana high court orders report, MLA blames officials', summary: '' }
  assert.equal(classifyStory(headline), 'haryana-news')
  assert.deepEqual(alternativeCategories(headline), ['governance', 'politics'])
  assert.deepEqual(alternativeCategories(headline, 1), ['governance'])
  assert.deepEqual(alternativeCategories({ title: 'Quiet morning' }), [])
})

test('foreign stories carried by Indian publishers go to World, not India or Governance (24 Nov audit)', () => {
  assert.equal(classifyStory({ title: 'Vietnam hot pot blast leaves six dead, dozens injured in Hanoi', publisherKeys: ['ndtv'] }), 'world')
  assert.equal(classifyStory({ title: 'Indonesia factory fire kills 12 workers', summary: 'The accident happened near Jakarta.', publisherKeys: ['the-hindu'] }), 'world')
  assert.equal(classifyStory({ title: 'COP31 talks collapse without deal on climate finance', publisherKeys: ['indian-express'] }), 'world')
  assert.equal(classifyStory({ title: 'Michigan court allows pay lawsuit against state agency to proceed', publisherKeys: ['hindustan-times'] }), 'world')
  // A foreign place plus an Indian link stays in its domestic desk.
  assert.equal(classifyStory({ title: 'Delhi High Court stays ministry notification on Dubai flight fares', publisherKeys: ['the-hindu'] }), 'governance')
  // Specific desks are unchanged.
  assert.equal(classifyStory({ title: 'Nvidia opens new chip design centre in Taiwan' }), 'technology')
})

// Stories the site filed in the wrong section between 12 and 16 Dec 2026 (headline and excerpt as published).
test('foreign stories without a keyword we knew go to World (16 Dec 2026)', () => {
  assert.equal(classifyStory({ title: "Ethel Caterham, world's oldest person and COVID survivor, dies aged 117", summary: 'Ethel Caterham died peacefully in Surrey at age 117, making her the longest-lived Briton on record.', publisherKeys: ['ndtv'] }), 'world')
  assert.equal(classifyStory({ title: 'Serbian explosives factory blast leaves 300 injured, triggers Baric evacuation', summary: 'Explosions at a factory near Belgrade injured 300 people.', publisherKeys: ['the-hindu'] }), 'world')
  assert.equal(classifyStory({ title: "Court grants late Australian man's full A$315,000 estate to former partner", summary: 'A NSW court overruled intestacy law.', publisherKeys: ['indian-express'] }), 'world')
  assert.equal(classifyStory({ title: "Belgium's Prime Minister Bart De Wever resigns after budget stalemate", summary: "Bart De Wever resigned as Belgium's Prime Minister after failed budget talks.", publisherKeys: ['hindustan-times'] }), 'world')
  assert.equal(classifyStory({ title: 'Sri Lankan President Dissanayake meets Chinese delegation in Colombo' }), 'world')
  // An Indian link still keeps a story at home, and a foreign market story with Indian money stays in Business.
  assert.notEqual(classifyStory({ title: 'Serbian firm signs ₹500 crore deal with Indian Railways' }), 'world')
  assert.equal(classifyStory({ title: 'Sensex falls as Belgian bank stocks drag European markets', summary: 'Indian investors sold shares.' }), 'business')
})

test('a list of cities in the summary does not outweigh the headline (gold prices, 13 Dec 2026)', () => {
  const story = { title: 'Gold prices steady across major cities on December 13', summary: 'Gold rates held in Mumbai, Delhi, Chennai, Kolkata, Bengaluru and Hyderabad.' }
  assert.equal(classifyStory(story), 'business')
})

test('one summary word does not put a story under Sports, Technology or Entertainment (asthma story, 14 Dec 2026)', () => {
  const story = { title: 'Asthma and outdoor play: How children can stay active despite air pollution', summary: 'Most children can safely join outdoor sports if parents check air quality.' }
  assert.notEqual(classifyStory(story), 'sports')
  assert.deepEqual(alternativeCategories(story).includes('sports'), false)
  // A real sports story still is one.
  assert.equal(classifyStory({ title: 'Mandhana hits century as India women level the ODI series', summary: 'The opener reached 100.' }), 'sports')
})

test('the written article can move a story to the desk it belongs to', () => {
  const allowed = SCHEDULE_SLUGS
  // The feed headline had no keyword at all; the written article is about football.
  assert.equal(
    refileCategory(
      { title: 'Barcelona team bus attacked by Zaragoza fans before La Liga match', excerpt: 'The football club said no player was hurt.', text: 'Barcelona players were on the team bus when Zaragoza fans threw stones before the La Liga match. The striker and the goalkeeper were unhurt.' },
      'india',
      allowed,
    ),
    'sports',
  )
  // A world story planned for India moves to World.
  assert.equal(refileCategory({ title: "World's oldest person dies aged 117", excerpt: 'She died in Surrey, England, the longest-lived Briton on record.' }, 'india', allowed), 'world')
  // A story that fits its planned desk stays.
  assert.equal(refileCategory({ title: 'Sensex jumps 400 points as RBI holds rates', excerpt: 'Banks and IT stocks led the gains.' }, 'business', allowed), null)
  // A small lead is not enough to move it.
  assert.equal(refileCategory({ title: 'Court backs customs demand from carmaker', excerpt: 'The high court upheld the tax claim against the company.' }, 'governance', allowed), null)
  // A story that fits two desks stays where it was planned.
  assert.equal(refileCategory({ title: "RBI's AI guidance for banks is voluntary, leaving customer safeguards uncertain", excerpt: "RBI's new AI guidance for financial institutions is advisory, not binding, as AI use expands." }, 'technology', allowed), null)
  // A sports story against a foreign team is not moved to World.
  assert.equal(refileCategory({ title: 'IND-W vs SA-W Test: South Africa resist as Indian bowlers struggle on Day 3', excerpt: 'South Africa ended Day 3 at 159/2, just 22 runs behind India.' }, 'sports', allowed), null)
  // The gold-price roundup planned for State goes to Business.
  assert.equal(refileCategory({ title: 'Gold prices steady in major Indian cities on December 13', excerpt: 'Gold prices in India stayed unchanged across major cities, with 22-carat and 24-carat rates holding steady.' }, 'state', allowed), 'business')
  // Never into a category the schedule cannot publish in.
  assert.equal(refileCategory({ title: "World's oldest person dies aged 117", excerpt: 'She died in Surrey, England.' }, 'india', ['india', 'business']), null)
})

// ─── State sections of 24 Dec 2026 ───────────────────────────────────────────

test('owner 24 Dec 2026: the five new state sections are shared out among the authors, Uttar Pradesh stays with Amit Gautam', () => {
  assert.equal(deskForSlug('delhi-news')?.authorName, 'Amit Gautam')
  assert.equal(deskForSlug('maharashtra-news')?.authorName, 'Rinki Gautam')
  assert.equal(deskForSlug('karnataka-news')?.authorName, 'Gaurav')
  assert.equal(deskForSlug('tamil-nadu-news')?.authorName, 'News Edition Desk')
  assert.equal(deskForSlug('kerala-news')?.authorName, 'Sanjay Kumar')
  assert.equal(deskForSlug('haryana-news')?.authorName, 'Sanjay Kumar')
  assert.equal(deskForSlug('uttar-pradesh-news')?.authorName, 'Amit Gautam')
})

test('state stories go to their state section', () => {
  assert.equal(classifyStory({ title: 'Mumbai local train services hit after waterlogging at Dadar' }), 'maharashtra-news')
  assert.equal(classifyStory({ title: 'Fadnavis announces new metro line for Pune' }), 'maharashtra-news')
  assert.equal(classifyStory({ title: 'Bengaluru traffic: BBMP closes flyover for repairs' }), 'karnataka-news')
  assert.equal(classifyStory({ title: 'Siddaramaiah meets farmers in Mysuru over drought relief' }), 'karnataka-news')
  assert.equal(classifyStory({ title: 'Chennai rains: schools shut in Chennai and Kanchipuram' }), 'tamil-nadu-news')
  assert.equal(classifyStory({ title: 'Sabarimala pilgrim rush: Kerala adds more buses from Kochi' }), 'kerala-news')
  assert.equal(classifyStory({ title: "Delhi's air quality turns severe, AQI crosses 450 in Anand Vihar" }), 'delhi-news')
  assert.equal(classifyStory({ title: 'Delhi Police arrest two in Rohini shooting' }), 'delhi-news')
})

test('a bare "New Delhi" dateline stays national', () => {
  assert.equal(classifyStory({ title: 'Centre and states meet in New Delhi on flood relief', summary: 'The Union government called the meeting in Delhi.' }), 'india')
})

test('films and team names keep their own desks', () => {
  assert.equal(classifyStory({ title: 'Chennai Super Kings sign new pace bowler ahead of IPL auction' }), 'sports')
  assert.equal(classifyStory({ title: 'Mumbai Indians retain captain for next IPL season' }), 'sports')
  assert.equal(classifyStory({ title: 'Kerala Blasters beat Bengaluru FC in Indian Super League thriller' }), 'sports')
  assert.equal(classifyStory({ title: 'Actor shoots new film in Kochi, trailer out next week' }), 'entertainment')
})

test('a Haryana story still goes to Haryana and a Lucknow story to Uttar Pradesh', () => {
  assert.equal(classifyStory({ title: 'Gurugram residents face waterlogging after heavy rain' }), 'haryana-news')
  assert.equal(classifyStory({ title: 'Lucknow traffic diverted for Republic Day rehearsal' }), 'uttar-pradesh-news')
})

test('a byline follows the desk when an article moves section, but a hand-written byline stays', () => {
  // The Uttarakhand story moved from Uttar Pradesh to Politics on 24 Dec 2026 kept the Uttar Pradesh byline.
  assert.equal(bylineAfterMove('Amit Gautam', 'uttar-pradesh-news', 'politics'), 'News Edition Desk')
  assert.equal(bylineAfterMove('amit  gautam', 'uttar-pradesh-news', 'politics'), 'News Edition Desk')
  // Same desk on both sides: nothing to change.
  assert.equal(bylineAfterMove('Sanjay Kumar', 'haryana-news', 'kerala-news'), null)
  assert.equal(bylineAfterMove('Sanjay Kumar', 'haryana-news', 'delhi-news'), 'Amit Gautam')
  // An editor's own name stays.
  assert.equal(bylineAfterMove('Priya Sharma', 'politics', 'world'), null)
  // A section with no desk keeps the byline.
  assert.equal(bylineAfterMove('News Edition Desk', 'politics', 'lifestyle'), null)
  assert.equal(bylineAfterMove(null, 'politics', 'world'), null)
})

test('a UP-lane article set in Delhi is recognised (25 Dec 2026)', async () => {
  const { upSetElsewhere } = await import('./desks')
  const delhiCase =
    'A complaint by a lawyer from Ambedkar Nagar in Uttar Pradesh led to an FIR over Delhi\u2019s voter list. He is in the Central Delhi Court Bar Association. ' +
    'He filed it at the IP Estate Police Station in Delhi. The name was on the New Delhi electoral rolls. He enrolled with the Bar Council of Delhi and practises in Delhi\u2019s courts. ' +
    'The case will proceed before the local magistrate in Delhi.'
  assert.equal(upSetElsewhere(delhiCase), true)
  const lucknow = 'Yogi Adityanath spoke in Lucknow to new lekhpals of Uttar Pradesh. He said UP had changed since 2017, and that Delhi-NCR investment reached Noida.'
  assert.equal(upSetElsewhere(lucknow), false)
})

test('a national trade story that names one UP export hub stays in Business (FTA outreach, 27 Dec 2026)', () => {
  assert.equal(classifyStory({
    title: 'Govt to Start FTA Utilisation Outreach for Exporters from January 5',
    summary: 'The government will begin a month-long FTA outreach on January 5, offering exporters in hubs like Bhadohi and Tirupur targeted training and support.',
  }), 'business')
  assert.equal(classifyStory({ title: 'India-UK free trade agreement gives exporters zero-duty access from July' }), 'business')
  // A UP headline still goes to Uttar Pradesh.
  assert.equal(classifyStory({ title: 'Bhadohi carpet exporters seek help as orders fall', summary: 'Exporters in Bhadohi say US tariffs have cut orders.' }), 'uttar-pradesh-news')
})

test('a national story that names UP only in passing is not a UP story (28 Dec 2026)', async () => {
  const { notUpStory } = await import('./desks')
  const fta = 'The Department of Commerce will run workshops for exporters in hubs including Bhadohi in Uttar Pradesh, Tirupur in Tamil Nadu and Ludhiana in Punjab. Bhadohi carpet makers will attend.'
  assert.equal(notUpStory('Govt to start FTA utilisation outreach for exporters from January 5', fta), true)
  assert.equal(notUpStory('Bhadohi carpet exporters get FTA workshop', fta), false)
})

test('a story about an Indian place that ties World goes home (31 Dec 2026, Jaipur)', () => {
  assert.equal(classifyStory({ title: 'Jaipur Police Call American Accused \u2018Extremely Cunning\u2019, Extend Custody', summary: 'A Jaipur court extended the custody of an American accused in a child abuse case.' }), 'state')
  assert.equal(classifyStory({ title: 'Indian-origin doctor charged in London fraud case' }), 'world')
  assert.equal(classifyStory({ title: 'Trump meets Putin in Moscow over Ukraine ceasefire' }), 'world')
})
