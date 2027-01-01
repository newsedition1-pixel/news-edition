import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { addIssue, isMagazineCoverPath, parseIssues } from './issue'
import { cleanWeb, matchStories, monthFromSlug, monthSlug, parseWeb, type CandidateArticle } from './web'

const BLOB = 'https://k6q9rdvofyugjlua.public.blob.vercel-storage.com/magazine/2026-12/'

test('an issue page lives at /magazine/<month>-<year>', () => {
  assert.equal(monthSlug('2026-12'), 'december-2026')
  assert.equal(monthSlug('2027-01'), 'january-2027')
  assert.equal(monthFromSlug('december-2026'), '2026-12')
  assert.equal(monthFromSlug('january-2027'), '2027-01')
  for (const bad of ['2026-12', 'decembre-2026', 'december-1999', 'December-2026', 'december-2026x']) assert.equal(monthFromSlug(bad), null)
})

test('the web cover has its own Blob path and is kept on the issue entry', () => {
  assert.ok(isMagazineCoverPath('magazine/2026-12/cover-december-2026.jpg'))
  assert.ok(!isMagazineCoverPath('magazine/2026-12/cover-december-2026.png'))
  assert.ok(!isMagazineCoverPath('covers/cover-december-2026.jpg'))
  const entry = { month: '2026-12', label: 'December 2026', url: `${BLOB}a.pdf`, bytes: 1, pages: 40, createdAt: '2027-01-01T03:30:00Z' }
  const [withCover] = parseIssues(JSON.stringify([{ ...entry, cover: `${BLOB}cover-december-2026-abc123.jpg` }]))
  assert.equal(withCover.cover, `${BLOB}cover-december-2026-abc123.jpg`)
  const [bad] = parseIssues(JSON.stringify([{ ...entry, cover: 'https://evil.example/x.jpg' }]))
  assert.equal(bad.cover, undefined)
  // A re-run of the PDF keeps the cover the page already had.
  assert.equal(addIssue([withCover], { ...entry, url: `${BLOB}b.pdf` })[0].cover, withCover.cover)
})

const december = JSON.parse(readFileSync(new URL('../../../newsroom/magazine/issues/2026-12.json', import.meta.url), 'utf8'))
const webPart = {
  editorsNote: december.editors_note,
  numbers: december.numbers,
  stories: december.stories.map((s: Record<string, unknown>) => ({ id: s.id, section: s.section, kicker: s.kicker, headline: s.headline, standfirst: s.standfirst })),
}

test('the December issue keeps its 31 summaries, note and numbers, and no story body', () => {
  const web = cleanWeb('2026-12', webPart)!
  assert.equal(web.stories.length, 31)
  assert.equal(web.editorsNote.length, 3)
  assert.equal(web.numbers.length, 12)
  assert.equal(web.stories[0].kicker, 'Uttar Pradesh 2027') // "Cover story · " is for print only
  assert.ok(web.stories.every((s) => !('body' in s)))
  assert.deepEqual(parseWeb(JSON.stringify(web)), web)
  assert.equal(cleanWeb('2026-12', { stories: webPart.stories.slice(0, 5) }), null) // too few to be a page
  assert.equal(cleanWeb('bad', webPart), null)
})

test('a summary that mentions AI-made pictures or a photo credit is left off', () => {
  const stories = webPart.stories.map((s: Record<string, unknown>, i: number) => (i === 1 ? { ...s, standfirst: 'Image: AI-generated illustration' } : s))
  const web = cleanWeb('2026-12', { ...webPart, stories })!
  assert.equal(web.stories.length, 30)
})

test('source ids are kept as numbers, at most 3', () => {
  const stories = webPart.stories.map((s: Record<string, unknown>, i: number) => (i === 0 ? { ...s, sources: [5, '7', 'x', -1, 9, 11] } : s))
  assert.deepEqual(cleanWeb('2026-12', { ...webPart, stories })!.stories[0].sources, [5, 7, 9])
})

// Real December articles on the site (its feed on 31 Dec 2026), with look-alikes next to each other.
const site: CandidateArticle[] = [
  [1, 'sp-demands-congress-candidate-names', 'SP Demands Congress Candidate Names for UP Polls Amid Seat-Sharing Tussle', 'SP has asked Congress to provide the names of its candidates for 76 UP assembly seats, with Ram Gopal Yadav warning some may not save their deposits as seat-sharing talks continue.'],
  [2, 'sp-objects-to-congress-bihar-yatra', 'SP Objects to Congress Bihar Yatra as Seat-Sharing Stalls in UP', 'Samajwadi Party leaders have raised concerns over Congress’s planned Bihar yatra, urging focus on the UP elections, while Congress says both campaigns can proceed.'],
  [3, 'up-unveils-bio-energy-policy-20', 'UP unveils Bio Energy Policy 2.0, launches portal to boost farm waste fuels', "Uttar Pradesh's Bio Energy Policy 2.0 brings a new portal, farm waste mapping, and targeted support for biofuel projects, aiming to benefit farmers and rural investors."],
  [4, 'aspirants-in-prayagraj-demand-tgt-pgt-re-exam', 'Aspirants in Prayagraj demand TGT-PGT re-exam, UPESSC insists process was fair', 'TGT-PGT exam candidates in Prayagraj demand a re-exam over alleged irregularities. UPESSC denies the charges and extends the objection window for answer keys.'],
  [5, 'congress-gfp-rgp-form-alliance-goa', 'Congress, GFP, RGP Form Alliance for 2027 Goa Elections After Shivakumar Visit', 'Congress, GFP and RGP have joined forces for the 2027 Goa Assembly elections, with DK Shivakumar leading talks. Seat-sharing details will be announced before the polls.'],
  [6, 'four-soldiers-feared-dead-avalanches-kupwara', "Four Soldiers Feared Dead as Avalanches Strike Kashmir's Kupwara, Bandipora", 'Four soldiers are believed dead after avalanches hit Army positions in Kupwara and Bandipora. Rescue operations and efforts to restore services are ongoing.'],
  [7, 'gurez-avalanche-over-60-missing', 'Gurez Avalanche: Over 60 Missing After Village Submerged in Snow in J&K', 'A devastating avalanche in Gurez, Jammu and Kashmir, has left more than 60 people missing in Gund Gul Sheikh village. Rescue operations face challenges from heavy snowfall.'],
  [8, 'trump-warns-cuba-of-force', "Trump warns Cuba of 'force like never seen' after US airstrikes on Havana military facility and shipyard", 'President Trump warned Cuba of overwhelming force if it retaliates after US airstrikes on a military facility and naval shipyard in Havana. Cuba denies developing offensive weapons.'],
  [9, 'us-and-cuban-diplomats-clash-at-un', 'US and Cuban Diplomats Clash at UN Over Airstrikes on Havana Shipyard', 'US and Cuban diplomats exchanged sharp words at the UN over airstrikes on Havana, as international leaders called for restraint and both embassies remain open.'],
  [10, 'three-killed-in-zaporizhzhia-prisoner-swap', 'Three killed in Zaporizhzhia as Russia and Ukraine confirm major prisoner swap', "Three people were killed in Zaporizhzhia in Russian strikes as Ukraine and Russia confirmed a 700-for-700 prisoner exchange before a New Year's truce."],
  [11, 'ukrainian-drone-strikes-crimea', 'Ukrainian Drone Strikes Disrupt Russian Military Operations in Crimea', 'Ukraine’s drone commander says strikes have forced Russian forces to scale back operations in Crimea, with Kyiv seeking to end all military use of the region by 2027.'],
  [12, 'top-10-ipo-stories-of-2026', 'Indian Mainboard IPOs Raised a Record ₹1.84 Lakh Crore in 2026', 'Indian mainboard IPOs raised a record ₹1.84 lakh crore across 128 issues in 2026, and the 10 largest brought in nearly ₹1 lakh crore.'],
  [13, 'india-targets-85-trillion-market-access', 'India Eyes FTA Partners With $85 Trillion Combined GDP as 8-9 Deals Near in 2027', 'India expects 8-9 new FTAs in 2027, taking the combined GDP of its FTA markets to about $85 trillion, as the Commerce Ministry plans a 1,000-person outreach for exporters.'],
  [14, 'india-tops-ai-research-output', 'India Tops AI Research Output, Lags China and US in Inventions and Impact', 'India leads the world in AI research output but remains behind China and the US in the number of inventions and the global influence of its research, the official tech atlas shows.'],
  [15, 'ai-adoption-and-silent-layoffs', 'AI Adoption and Silent Layoffs Reshape India’s 2026 Job Market', "AI-driven hiring and silent layoffs have split India's 2026 job market, with entry-level IT jobs shrinking and non-IT sectors and AI roles seeing gains."],
  [16, 'yogi-adityanath-noida-visit-myth', 'Yogi Adityanath Claims End to Noida Visit Myth, Focuses on Inclusive Growth', 'Yogi Adityanath declared the end of the Noida visit myth and announced new religious projects, promising fair compensation for affected residents in Uttar Pradesh.'],
  [17, 'russian-attacks-kill-10-in-ukraine', 'Russian Attacks Kill 10 in Ukraine, Drone Incidents Reported in Europe', 'Russian attacks killed 10 in Ukraine, with regional officials confirming civilian deaths. Drone incidents in Moldova, Poland, and Finland raised security concerns.'],
  [18, 'cbfc-chief-says-nearly-20-certified-films', 'CBFC Chief Says Nearly 20% Certified Films Are Modified After Release', 'CBFC chairperson Shashi Shekhar Vempati says nearly 20% of certified films are changed after release, as seen in recent edits to King and Makkal Kaavalan.'],
  // The rest of the feed, titles only: the month's other news, so common words are common here too.
  [19, 'lucknow-police-official-urges-ai-traffic-signals', 'Lucknow Police Official Urges AI Traffic Signals to Tackle Daily Jams', ''],
  [20, 'mumbai-police-shifts-cyber-fraud-cases', 'Mumbai Police Shifts Cyber Fraud Cases Up to ₹1 Crore to Local Stations', ''],
  [21, 'allahabad-high-court-grants-divorce', 'Allahabad High Court Grants Divorce After 15-Day Marriage, Citing Irretrievable Breakdown', ''],
  [22, 'jnu-student-killed-by-roommate', 'JNU Student Killed by Roommate in Hostel Room, Delhi Police Say', ''],
  [23, 'allahabad-high-court-orders-end-to-quota', 'Allahabad High Court Orders Immediate End to 91.76% Quota in UP Medical Colleges', ''],
  [24, 'jaipur-police-call-american-accused', 'Jaipur Police Call American Accused ‘Extremely Cunning’, Extend Custody', ''],
  [25, 'avalanche-toll-rises-to-23', 'Avalanche Toll Rises to 23 in J&K, Ladakh; Three Still Missing', 'The avalanche toll in J&K and Ladakh has climbed to 23, with three people still missing as rescue teams continue operations and authorities warn of further risks.'],
  [26, 'trump-touts-venezuela-oil-deal', 'Trump Touts Venezuela Oil Deal as US Gains Control of Key Reserves', ''],
  [27, 'yes-bank-clears-smbc-deal', 'Yes Bank Clears ₹53,180 Crore SMBC Deal, Japan’s SMBC Set to Become Promoter', ''],
  [28, 'supreme-court-raises-alarm-public-service-commissions', "Supreme Court Raises Alarm Over Public Service Commissions' Integrity Crisis", ''],
  [29, 'up-bjp-drops-vijender-hooda', 'UP BJP Drops Vijender Hooda After Scam Allegations Spark Criticism', ''],
  [30, 'rijiju-calls-congress-anarchic', "Rijiju Says Congress Wants Matters 'Decided on the Streets' After Tribal Debate Walkout", ''],
  [31, 'mysuru-cop-suspended', 'Mysuru Cop Suspended for Singing Hymn in Uniform During Hanuman Jayanti Procession', ''],
  [32, 'telangana-water-crisis', 'Telangana Water Crisis: Govt Shifts Focus to Drinking Supply, Alternative Crops', ''],
  [33, 'nh-9-accident-greater-noida-engineer', "NH-9 Accident: Greater Noida Engineer Arrested After Ghaziabad Biker's Death", ''],
  [34, 'india-based-neutrino-observatory-ends', 'India-based Neutrino Observatory Project Ends After Years of Delays and Disputes', ''],
  [35, 'allahabad-high-court-stops-lt-grade-results', 'Allahabad High Court Stops LT Grade Teacher Exam Results Over Disability Quota', ''],
  [36, 'azam-khan-attacks-mohammed-shami', 'Azam Khan attacks Mohammed Shami over RLD post, Shami and party push back', ''],
  [37, 'sanjay-raut-gaddar-remark', "Sanjay Raut Denies Calling Sambhaji Maharaj a 'Gaddar' as BJP Protests Grow", ''],
  [38, 'two-held-for-asi-joga-singhs-murder', 'Two Held for ASI Joga Singh’s Murder, Police Allege Links to ISI-Backed Network', ''],
  [39, 'allahabad-hc-saharanpur-mosque', 'Allahabad HC Reserves Verdict, Keeps Stay on Damages Recovery in Saharanpur Mosque Case', ''],
  [40, 'jalalabad-doctor-suicide', 'Jalalabad doctor suicide: Husband faces abetment case after family’s complaint', ''],
  [41, 'calcutta-high-court-cid-dig-rubel-sheikh', 'Calcutta High Court Assigns CID DIG to Probe Rubel Sheikh Encounter', ''],
  [42, 'ajith-kumar-kerala-psc-vigilance', 'Ajith Kumar Appointed to Kerala PSC Vigilance Post as Inquiry Continues', ''],
  [43, 'three-held-in-meghalaya-coal-mine-blast', 'Three Held in Meghalaya Coal Mine Blast as Rescue Teams Search for Victims', ''],
  [44, 'up-police-seize-22-trucks-sand-mining', 'UP Police seize 22 trucks in major illegal sand mining bust near Bihar', ''],
  [45, 'american-couple-in-jaipur', 'American Couple Arrested in Jaipur Over Secretly Filming Children', ''],
  [46, 'uttar-pradesh-codeine-cough-syrups', 'Uttar Pradesh Calls for Central Digital Tracking of Codeine-Based Cough Syrups', ''],
  [47, 'tamil-nadu-muthalvar-padaippagam', 'Tamil Nadu Orders Colour Change at Muthalvar Padaippagam After TVK Dispute', ''],
  [48, 'calcutta-hc-declines-second-autopsy', 'Calcutta HC Declines Second Autopsy in Bengal Police Encounter Death', ''],
  [49, 'cm-kamal-yojana-yogi-adityanath', 'CM Kamal Yojana Disbursement: Yogi Adityanath Assures Aid for Women Without Voter ID', 'Yogi Adityanath confirmed that all eligible women, including those with voter ID issues, will receive CM Kamal Yojana assistance in phased disbursements.'],
  [50, 'rbi-faces-2027-test', 'RBI Faces 2027 Test: Inflation, Forex Reserve Rebuilding and Regulatory Uncertainty', ''],
].map(([id, slug, title, excerpt]) => ({ id: id as number, slug: slug as string, title: title as string, excerpt: excerpt as string, views: 10 }))

const links = matchStories(cleanWeb('2026-12', webPart)!.stories, site)

test('each December story finds its own article, not a look-alike', () => {
  const expect: Record<string, string> = {
    bioenergy: 'up-unveils-bio-energy-policy-20',
    goa: 'congress-gfp-rgp-form-alliance-goa',
    avalanche: 'gurez-avalanche-over-60-missing', // the story is about Gurez since the 31 December corrections
    cuba: 'trump-warns-cuba-of-force',
    ukraine: 'three-killed-in-zaporizhzhia-prisoner-swap',
    ipo: 'top-10-ipo-stories-of-2026',
    fta2027: 'india-targets-85-trillion-market-access',
    atlas: 'india-tops-ai-research-output',
    jobs: 'ai-adoption-and-silent-layoffs',
  }
  for (const [id, slug] of Object.entries(expect)) assert.equal(links.get(id)?.slug, slug, id)
})

test('an approved issue file may name a story\'s article; anything that is not an address is dropped', () => {
  const named = december.stories.filter((s: { article?: string }) => s.article)
  assert.equal(named.length, 12)
  assert.equal(new Set(named.map((s: { article: string }) => s.article)).size, 12)
  const stories = december.stories.map((s: { id: string; article?: string }, i: number) => ({ ...webPart.stories[i], article: s.id === 'yogi' ? 'https://example.com/x' : s.article }))
  const web = cleanWeb('2026-12', { ...webPart, stories })!
  assert.equal(web.stories.find((s) => s.id === 'chinakuri')?.article, 'chinakuri-mine-blast-36-bodies-found-search-for-20-trapped-miners-continues')
  assert.equal(web.stories.find((s) => s.id === 'yogi')?.article, undefined)
})

// The Yogi story is about lekhpal jobs, the TGT story about the STF arrests, the cover about seat talks in general and Chinakuri
// about a mine in West Bengal: the list has articles that share their words (Yogi Adityanath, TGT, seat-sharing, a coal mine
// blast in Meghalaya) but not their story, so they link to none.
test('a story with no article of its own on the list links to none', () => {
  for (const id of ['yogi', 'tgt', 'cover', 'chinakuri', 'messi', 'maradona', 'chess', 'epstein', 'chips', 'canada']) assert.equal(links.get(id), undefined, id)
})

test('every article is linked at most once, and never one already taken', () => {
  const ids = [...links.values()].map((c) => c.id)
  assert.equal(new Set(ids).size, ids.length)
  assert.equal(matchStories(cleanWeb('2026-12', webPart)!.stories, site, new Set([8])).get('cuba')?.id === 8, false)
})
