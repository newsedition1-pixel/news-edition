import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  SITE_LANGUAGE, SITE_LOCALE, newsArticleJsonLd, organizationJsonLd, sourceCitations, wordCountOf,
  SPEAKABLE_ATTR, SPEAKABLE_SELECTORS, contentLocationFor, haryanaTownIn, EDITOR_IN_CHIEF,
  articleTitleText, articleTitleField, seoTitleLooksCut, categoryDescription, SECTION_TOPICS, articleDescription, wholeSentences, DESC_MAX, DESC_SOFT_MAX, DESC_THIN,
} from './seo'
import { pageParam, pagedUrl, authorDescription } from './seo'

const sources = `
<h2>Further reading</h2><ul>
<li><a href="https://www.thehindu.com/news/a?x=1&amp;y=2">The Hindu: court story</a></li>
<li><a href="https://newsedition.in/article/other">Our earlier story</a></li>
<li><a href="https://www.bbc.com/news/b">BBC: background</a></li>
</ul>
<p><em>Cover image: courtesy <a href="https://commons.wikimedia.org/wiki/File:X.jpg">Wikimedia Commons</a>.</em></p>
<p><strong>Source:</strong> <a href="https://www.thehindu.com/news/a?x=1&amp;y=2">The Hindu</a>, <a href="https://www.ndtv.com/c">NDTV</a></p>`

test('sourceCitations: further reading and the Source line, deduped, no own-site or image-credit links', () => {
  const out = sourceCitations(sources)
  assert.deepEqual(out.map((c) => c.url), [
    'https://www.thehindu.com/news/a?x=1&y=2',
    'https://www.bbc.com/news/b',
    'https://www.ndtv.com/c',
  ])
  assert.equal(out[0].name, 'The Hindu: court story')
})

test('sourceCitations: empty or link-less input gives an empty list; max is respected', () => {
  assert.deepEqual(sourceCitations(''), [])
  assert.deepEqual(sourceCitations(null), [])
  assert.deepEqual(sourceCitations('<p><strong>Source:</strong> The Hindu</p>'), [])
  assert.equal(sourceCitations(sources, 2).length, 2)
})

test('sourceCitations: HTML entities in a link name become plain characters', () => {
  const html = '<p><strong>Source:</strong> <a href="https://a.example/x">India &amp; Canada &#39;very close&#39; &quot;talks&quot; &#x2019;s</a></p>'
  assert.equal(sourceCitations(html)[0].name, 'India & Canada \'very close\' "talks" \u2019s')
})

test('wordCountOf counts words and ignores tags', () => {
  assert.equal(wordCountOf('<p>One two</p><h2>three  four&nbsp;five</h2>'), 5)
  assert.equal(wordCountOf(''), 0)
  assert.equal(wordCountOf(null), 0)
})

test('NewsArticle JSON-LD: author @id matches the author page, wordCount and citation present', () => {
  const ld = newsArticleJsonLd({
    slug: 's', title: 'T', excerpt: 'E',
    publishedAt: new Date('2026-11-24T10:00:00Z'),
    author: { id: 'abc', name: 'GAURAV' },
    wordCount: 640,
    citations: [{ url: 'https://www.bbc.com/news/b', name: 'BBC' }],
  })
  assert.equal((ld.author as Array<Record<string, unknown>>)[0]['@id'], 'https://newsedition.in/author/abc/gaurav#person')
  assert.equal(ld.wordCount, 640)
  assert.deepEqual(ld.citation, [{ '@type': 'CreativeWork', name: 'BBC', url: 'https://www.bbc.com/news/b' }])
})

// The site is Indian English: JSON-LD says en-IN, og:locale says en_IN, so the <html lang> must say en-IN too (it said "en" until 15 Dec 2026).
test('site language: en-IN everywhere, and the root layout takes <html lang> from it', () => {
  assert.equal(SITE_LANGUAGE, 'en-IN')
  assert.equal(SITE_LOCALE.replace('_', '-'), SITE_LANGUAGE)
  assert.equal(newsArticleJsonLd({ slug: 's', title: 'T' }).inLanguage, SITE_LANGUAGE)
  const layout = readFileSync(join(process.cwd(), 'src/app/layout.tsx'), 'utf8')
  assert.match(layout, /<html lang=\{SITE_LANGUAGE\}/)
  assert.doesNotMatch(layout, /<html lang="/)
  // CLAUDE.md: the root layout must never read cookies()/headers() (next/headers), which would make every page dynamic.
  assert.doesNotMatch(layout, /from ['"]next\/headers['"]/)
})

test('NewsArticle JSON-LD: no wordCount / citation keys when there is nothing to say', () => {
  const ld = newsArticleJsonLd({ slug: 's', title: 'T' })
  assert.equal('wordCount' in ld, false)
  assert.equal('citation' in ld, false)
})

// 16 Dec 2026 (weekly SEO suite): voice assistants and AI answer engines read the parts of a page that are marked speakable.
test('NewsArticle JSON-LD: speakable selectors name elements the article page really marks', () => {
  const ld = newsArticleJsonLd({ slug: 's', title: 'T' })
  assert.deepEqual(ld.speakable, { '@type': 'SpeakableSpecification', cssSelector: SPEAKABLE_SELECTORS })
  assert.deepEqual(SPEAKABLE_SELECTORS, [`h1[${SPEAKABLE_ATTR}]`, `p[${SPEAKABLE_ATTR}]`])
  const page = readFileSync(join(process.cwd(), 'src/app/(public)/article/[slug]/page.tsx'), 'utf8')
  assert.match(page, new RegExp(`<h1 [^>]*${SPEAKABLE_ATTR}[ >]`))
  assert.match(page, new RegExp(`<p className=\\{styles\\.excerpt\\} ${SPEAKABLE_ATTR}>`))
})

test('NewsArticle JSON-LD: Haryana News stories carry contentLocation Haryana, national sections none', () => {
  const haryana = newsArticleJsonLd({ slug: 's', title: 'T', category: { name: 'Haryana News', slug: 'haryana-news' } })
  assert.deepEqual(haryana.contentLocation, {
    '@type': 'AdministrativeArea',
    name: 'Haryana',
    containedInPlace: { '@type': 'Country', name: 'India' },
  })
  for (const slug of ['india', 'world', 'sports', 'state', undefined, null]) {
    const ld = newsArticleJsonLd({ slug: 's', title: 'T', category: { name: 'X', slug } })
    assert.equal('contentLocation' in ld, false, String(slug))
  }
  assert.equal('contentLocation' in newsArticleJsonLd({ slug: 's', title: 'T' }), false)
  assert.equal(contentLocationFor('haryana-news')?.name, 'Haryana')
  assert.equal(contentLocationFor(''), null)
})

test('Organization JSON-LD: policies and contact point point at real pages', () => {
  const org = organizationJsonLd()
  assert.equal(org.ethicsPolicy, 'https://newsedition.in/editorial-policy')
  assert.equal(org.correctionsPolicy, 'https://newsedition.in/corrections')
  assert.equal(org.contactPoint.url, 'https://newsedition.in/contact')
  assert.deepEqual(org.areaServed.map((a) => a.name), ['India', 'Haryana'])
})

// 16 Dec 2026 (weekly SEO suite): entity data for Google and AI answer engines. Every fact is on a public page.
test('Organization JSON-LD: founder, names, office, languages and topics are the ones the site states', () => {
  const org = organizationJsonLd()
  assert.deepEqual(org.alternateName, ['News Edition', 'newsedition.in'])
  assert.equal(org.founder['@id'], 'https://newsedition.in/about#founder')
  assert.equal(org.founder.name, 'Amit Gautam')
  assert.equal(org.founder.jobTitle, 'Founder and Editor-in-Chief')
  assert.equal(org.knowsLanguage, 'en-IN')
  assert.ok(org.knowsAbout.includes('Haryana news') && org.knowsAbout.includes('Sports') && org.knowsAbout.includes('Technology'))
  assert.equal(org.address['@type'], 'PostalAddress')
  assert.equal(org.address.addressLocality, 'Noida')
  assert.equal(org.address.addressRegion, 'Uttar Pradesh')
  assert.equal(org.address.postalCode, '201301')
  assert.equal(org.contactPoint.telephone, '+91 92206 36200')
  // The structured office and phone must be the ones the Contact page prints.
  const contact = readFileSync(join(process.cwd(), 'src/app/(public)/contact/page.tsx'), 'utf8')
  assert.match(contact, /Studio No\. 8, 1st Floor, H Block 183/)
  assert.match(contact, /Sector-63, Noida/)
  assert.match(contact, /201301/)
  assert.match(contact, /\+91 92206 36200/)
  // One contact email and one WhatsApp number everywhere (30 Dec 2026).
  assert.equal(org.contactPoint.email, 'editor@newsedition.in')
  assert.match(contact, /mailto:editor@newsedition\.in/)
  assert.match(contact, /wa\.me\/919220636200/)
  assert.doesNotMatch(contact, /newsedition1@gmail\.com|74177/)
  // The founder is the Editor-in-Chief the About page names, and the site names no one else as owner in JSON-LD.
  assert.equal(org.founder.name, EDITOR_IN_CHIEF)
})

// Live cases of 24 Nov 2026: the pipeline trims SEO titles to 60 characters at a word, leaving titles that end mid-phrase.
test('seoTitleLooksCut: dangling last word, ellipsis, or a word the headline continues after', () => {
  assert.equal(seoTitleLooksCut('Vietnam hot pot blast leaves six dead, dozens injured in', 'Vietnam hot pot blast leaves six dead, dozens injured in Hanoi'), true)
  assert.equal(seoTitleLooksCut('Vaibhav Sooryavanshi record: fastest List A century and', 'Vaibhav Sooryavanshi sets fastest List A century and double century'), true)
  assert.equal(seoTitleLooksCut('Anthropic shares slip under $83 IPO price after historic', 'Anthropic shares slip under $83 IPO price just days after historic debut'), true)
  assert.equal(seoTitleLooksCut('Mahindra to provide discounts for replacement of old…', 'Mahindra to provide discounts for replacement of old trucks, buses'), true)
  // Live 29 Nov 2026: "... and global chip" (56 characters), headline says "chips" before its last word.
  assert.equal(seoTitleLooksCut('Nvidia AI chips drive generative AI boom and global chip', 'Nvidia AI chips transform generative AI but spark race and shortages'), true)
})

test('seoTitleLooksCut: a plural match only counts when the headline goes on after it', () => {
  // "panel" matches the headline's "panels", but that is the headline's last word: nothing was cut.
  assert.equal(seoTitleLooksCut('Solar makers welcome new India rules on imported solar panel', 'Solar makers welcome India rules on imported panels'), false)
  assert.equal(seoTitleLooksCut('Short title with chip', 'Nvidia AI chips transform generative AI but spark race and shortages'), false)
})

test('seoTitleLooksCut: complete SEO titles are kept', () => {
  assert.equal(seoTitleLooksCut('GSK launches Blenrep multiple myeloma therapy in India', 'GSK launches Blenrep, first BCMA-targeted therapy for relapsed multiple myeloma in India'), false)
  assert.equal(seoTitleLooksCut('Haryana CM Saini calls for stronger local governance', 'Haryana CM Saini urges stronger local governance for better services'), false)
  assert.equal(seoTitleLooksCut('Microsoft CEO on Human Control in AI Development', 'Microsoft CEO Highlights Importance of Human Oversight in Superintelligence'), false)
  assert.equal(seoTitleLooksCut("China's consumer spending push stumbles; know why?", "China's consumer spending push stumbles; know why?"), false)
  assert.equal(seoTitleLooksCut('', 'Anything'), false)
})

test('articleTitleText: a cut SEO title falls back to the full headline (up to 90 characters)', () => {
  assert.equal(
    articleTitleText('Vietnam hot pot blast leaves six dead, dozens injured in', 'Vietnam hot pot blast leaves six dead, dozens injured in Hanoi'),
    'Vietnam hot pot blast leaves six dead, dozens injured in Hanoi',
  )
  assert.equal(
    articleTitleText('Anthropic shares slip under $83 IPO price after historic', 'Anthropic shares slip under $83 IPO price just days after historic debut'),
    'Anthropic shares slip under $83 IPO price just days after historic debut',
  )
  assert.equal(
    articleTitleText('GSK launches Blenrep multiple myeloma therapy in India', 'GSK launches Blenrep, first BCMA-targeted therapy for relapsed multiple myeloma in India'),
    'GSK launches Blenrep multiple myeloma therapy in India',
  )
  // No SEO title: the headline itself, whole when it fits.
  assert.equal(articleTitleText(null, 'Mahindra to provide discounts for replacement of old trucks, buses'), 'Mahindra to provide discounts for replacement of old trucks, buses')
})

test('articleTitleText: headlines of 76 to 90 characters are used whole, not cut with an ellipsis', () => {
  // Live 29 Nov 2026, 3 of the 5 newest titles ended "... with technology, not just…", "... in Jharkhand’s…", "... in Christchurch…".
  const rajnath = 'Rajnath Singh tells NDA cadets: Prepare to lead with technology, not just manpower'
  assert.equal(articleTitleText('Rajnath Singh tells NDA cadets: Prepare to lead with', rajnath), rajnath)
  const ramgarh = '13 from Bihar killed as SUV collides with heavy vehicle in Jharkhand’s Ramgarh'
  assert.equal(articleTitleText('13 from Bihar killed as SUV collides with heavy vehicle in', ramgarh), ramgarh)
  const nvidia = 'Nvidia AI chips transform generative AI but spark race and shortages'
  assert.equal(articleTitleText('Nvidia AI chips drive generative AI boom and global chip', nvidia), nvidia)
  assert.deepEqual(articleTitleField(rajnath), { absolute: rajnath })
})

test('articleTitleText: a long headline is shortened at a word, never ending on "to" / "and", with an ellipsis', () => {
  const h = 'Tata Steel to Sell Tubes Business and Tata Steel Colors to APL Apollo for ₹28,000 Crore in a big deal'
  const t = articleTitleText('Tata Steel to Sell Tubes Business and Tata Steel Colors to', h)
  assert.ok(t.length <= 90, t)
  assert.ok(t.endsWith('…'), t)
  assert.doesNotMatch(t, /\s(to|and|for|in|of)…$/i)
  assert.ok(h.startsWith(t.slice(0, -1)), t)
})

test('articleTitleField: short titles keep the layout suffix, longer ones are absolute', () => {
  assert.equal(articleTitleField('Short headline here'), 'Short headline here')
  assert.deepEqual(articleTitleField('Vietnam hot pot blast leaves six dead, dozens injured in Hanoi'), { absolute: 'Vietnam hot pot blast leaves six dead, dozens injured in Hanoi' })
})

test('categoryDescription: no "News news" for a category whose name ends in News', () => {
  assert.equal(categoryDescription('Haryana News'), 'Latest Haryana News today: top stories, updates and analysis from NewsEdition.')
  assert.equal(categoryDescription('India'), 'Latest India news today: top stories, updates and analysis from NewsEdition.')
  // A description too short to say anything is replaced (it is still shown on the page itself).
  assert.equal(categoryDescription('India', 'Own text.'), 'Latest India news today: top stories, updates and analysis from NewsEdition.')
  assert.equal(
    categoryDescription('India', 'Breaking stories from Delhi, Mumbai and every state, checked and updated all day.'),
    'Breaking stories from Delhi, Mumbai and every state, checked and updated all day.',
  )
})

// Live category descriptions (6 Dec 2026 audit): /world 29 characters, /sports and /technology cut at 151-153 with "…".
test('categoryDescription: a thin description becomes a sentence about the section, never "Latest world news and updates"', () => {
  const d = categoryDescription('World', 'Latest world news and updates', 'world')
  assert.equal(d, 'Latest World news today on NewsEdition: international news and its impact on India, with new stories through the day.')
  assert.ok(d.length <= DESC_MAX)
  assert.equal(
    categoryDescription('Haryana News', null, 'haryana-news'),
    'Latest Haryana News today on NewsEdition: local news from Haryana, with new stories through the day.',
  )
})

test('categoryDescription: a long description keeps its whole first sentences instead of a cut', () => {
  const sports = 'Stay updated with the latest sports news, breaking updates, match results, live scores, and expert analysis from around the world. News Edition brings you comprehensive coverage of cricket, football, hockey, tennis, badminton, and other major sporting events.'
  assert.equal(
    categoryDescription('Sports', sports, 'sports'),
    'Stay updated with the latest sports news, breaking updates, match results, live scores, and expert analysis from around the world.',
  )
  // First sentence alone is longer than 155 characters: the section sentence is used.
  const state = 'Get the latest state-wise news, breaking updates, politics, government decisions, business, education, crime, infrastructure, and important developments from across India. Stay informed with reliable and timely coverage.'
  assert.equal(categoryDescription('State', state, 'state'), 'Latest State news today on NewsEdition: news from Indian states, with new stories through the day.')
  for (const slug of ['india', 'world', 'politics', 'business', 'entertainment', 'sports', 'technology', 'governance', 'state', 'haryana-news']) {
    const d = categoryDescription(slug, null, slug)
    assert.ok(d.length >= 50 && d.length <= DESC_MAX && !d.endsWith('…'), d)
  }
})

// Live 27 Dec 2026: /uttar-pradesh-news had "Latest Uttar Pradesh news today on NewsEdition: news from Uttar Pradesh:
// Lucknow, Noida, Kanpur, Varanasi and every district, with new stories through…" (the state sections of 24 Dec).
test('categoryDescription: the state sections get a whole sentence that names the state once', () => {
  assert.equal(
    categoryDescription('Uttar Pradesh', null, 'uttar-pradesh-news'),
    'Latest Uttar Pradesh news today on NewsEdition: Lucknow, Noida, Kanpur, Varanasi and every district, with new stories through the day.',
  )
  const names: Record<string, string> = {
    'uttar-pradesh-news': 'Uttar Pradesh', 'delhi-news': 'Delhi', 'maharashtra-news': 'Maharashtra', 'karnataka-news': 'Karnataka',
    'tamil-nadu-news': 'Tamil Nadu', 'kerala-news': 'Kerala', 'haryana-news': 'Haryana',
  }
  for (const slug of Object.keys(SECTION_TOPICS)) {
    const name = names[slug] ?? slug.charAt(0).toUpperCase() + slug.slice(1)
    const d = categoryDescription(name, '', slug)
    assert.ok(d.length >= 50 && d.length <= DESC_MAX, `${slug}: ${d.length} ${d}`)
    assert.ok(!d.endsWith('…') && d.endsWith('.'), `${slug}: ${d}`)
    assert.ok(!/news from [^:]+:/.test(d), `${slug} names the section twice: ${d}`)
  }
})

test('seoTitleLooksCut: a title that ends on a possessive is cut (live 27 Dec 2026)', () => {
  const headline = 'No Evidence of Big Cat Found in Lucknow’s Faizullaganj After 40-Hour Search'
  assert.equal(seoTitleLooksCut('Big cat sighting: No evidence found in Lucknow’s', headline), true)
  assert.equal(articleTitleText('Big cat sighting: No evidence found in Lucknow’s', headline), headline)
  assert.equal(seoTitleLooksCut("Delhi court rejects bail plea in Rahul Gandhi's", "Delhi court rejects bail plea in Rahul Gandhi's defamation case"), true)
  // A possessive inside the title, a plural and a complete title stay as they are.
  assert.equal(seoTitleLooksCut('Lucknow’s Faizullaganj search finds no big cat', headline), false)
  assert.equal(seoTitleLooksCut('India beat Australia to win the series', 'India beat Australia to win the series'), false)
})

test('wholeSentences: whole sentences only; abbreviations, initials and decimals do not end one', () => {
  assert.equal(wholeSentences('One two three. Four five six. Seven eight', 30), 'One two three. Four five six.')
  assert.equal(wholeSentences('One two three. Four five six.', 20), 'One two three.')
  assert.equal(wholeSentences('A very long first sentence that does not fit at all.', 20), '')
  assert.equal(wholeSentences('Short. Then more', 100, 10), '')
  assert.equal(wholeSentences('Dr. Kaul met U.S. officials on Monday. Talks went on.', 45), 'Dr. Kaul met U.S. officials on Monday.')
  assert.equal(wholeSentences('Net at Rs 13.5 crore. Chennai led.', 25), 'Net at Rs 13.5 crore.')
  assert.equal(wholeSentences('He said "it is over." Then he left.', 25), 'He said "it is over."')
})

// The three cut descriptions among the five newest articles on 6 Dec 2026 (SEO description as stored, excerpt).
test('articleDescription: a description cut with "…" gives way to whole sentences or the complete excerpt', () => {
  assert.equal(
    articleDescription({
      seoDescription: "Maatrubhumi box office collections cross Rs 20 crore worldwide, India net at Rs 13.5 crore, with Chennai leading occupancy. See how Salman Khan's latest…",
      excerpt: 'Maatrubhumi earned Rs 13.5 crore net in India in two days, with Chennai seeing the highest occupancy and overseas collections boosting its global total to Rs 23.75 crore.',
    }),
    'Maatrubhumi box office collections cross Rs 20 crore worldwide, India net at Rs 13.5 crore, with Chennai leading occupancy.',
  )
  assert.equal(
    articleDescription({
      seoDescription: "Baramati debates NCP (SP)'s support for the BJP in the delimitation vote, raising questions about party loyalty, resignations, and the future of the Pawar…",
      excerpt: "Baramati residents question NCP (SP)'s support for the BJP on the delimitation vote, with resignations and debate over party loyalty and future alliances.",
    }),
    "Baramati residents question NCP (SP)'s support for the BJP on the delimitation vote, with resignations and debate over party loyalty and future alliances.",
  )
  assert.equal(
    articleDescription({
      seoDescription: 'West Bengal CM says Bangladesh is now the epicentre of terrorism after threat emails. Police probe possible cross-border links. Find out what changes for…',
      excerpt: 'West Bengal CM Suvendu Adhikari has called Bangladesh the new epicentre of terrorism after a recent threat email, with police probing possible cross-border links.',
    }),
    'West Bengal CM says Bangladesh is now the epicentre of terrorism after threat emails. Police probe possible cross-border links.',
  )
})

// Two of the 11 newest articles on 15 Dec 2026: a description cut at 151 characters with the excerpt one sentence of 164,
// and a complete but thin one (70 and 74 characters).
test('articleDescription: a long whole sentence beats a description cut mid-phrase', () => {
  const excerpt = 'The Supreme Court has told Tamil Nadu authorities to shut 198 tanneries for polluting the Palar river, setting a two-week deadline to fix treatment plant failures.'
  assert.ok(excerpt.length > DESC_MAX && excerpt.length <= DESC_SOFT_MAX)
  assert.equal(
    articleDescription({
      seoDescription: 'Supreme Court orders closure of 198 tanneries for Palar river pollution in Tamil Nadu, demanding urgent reforms and updated inspection before the next…',
      excerpt,
    }),
    excerpt,
  )
  // Past the soft limit the old order applies: the body's first sentence, else the cut description at a word.
  const huge = 'x'.repeat(DESC_SOFT_MAX + 20) + '.'
  assert.equal(articleDescription({ seoDescription: 'A cut description that stops in the middle of the…', excerpt: huge }), 'A cut description that stops in the middle of the…')
})

test('articleDescription: a thin stored description gives way to a clearly fuller whole text', () => {
  assert.equal(
    articleDescription({
      seoDescription: 'RBI ai guidance for the financial sector is voluntary, not compulsory.',
      excerpt: "RBI's new AI guidance for financial institutions is advisory, not binding, raising concerns about uneven customer protection and accountability as AI use expands.",
    }),
    "RBI's new AI guidance for financial institutions is advisory, not binding, raising concerns about uneven customer protection and accountability as AI use expands.",
  )
  // Two sentences that do not fit: the first one is fuller than the thin description.
  assert.equal(
    articleDescription({
      seoDescription: 'Retail inflation rose to 6.17% in November, driven by soaring food prices.',
      excerpt: 'Retail inflation hit 6.17% in November, led by sharp increases in food prices like onions and sugar. Further RBI rate hikes may follow if price pressures persist.',
    }),
    'Retail inflation hit 6.17% in November, led by sharp increases in food prices like onions and sugar.',
  )
  // Not clearly fuller (less than 20 characters more), or nothing to offer: the stored description stays.
  const thin = 'Retail inflation rose to 6.17% in November, driven by soaring food prices.'
  assert.equal(articleDescription({ seoDescription: thin, excerpt: 'Retail inflation rose to 6.17% in November, driven by soaring food prices today.' }), thin)
  assert.equal(articleDescription({ seoDescription: thin, excerpt: '' }), thin)
  assert.equal(articleDescription({ seoDescription: thin, excerpt: 'Short.' }), thin)
  // A stored description of 90+ characters is never replaced.
  const ok = 'Six children and an elderly man died in a strike on a Saada home, which the Houthis attribute to Saudi forces.'
  assert.ok(ok.length >= DESC_THIN)
  assert.equal(articleDescription({ seoDescription: ok, excerpt: 'Six children and an elderly man died in a strike on a Saada home, which the Houthis attribute to Saudi forces. Two more were killed in a separate attack on a Hodeida factory.' }), ok)
})

// The same two articles on the live site after the first fix: their stored descriptions are cut at 155 characters, and the
// first whole sentence of each is only 70 and 74 characters, which used to end the search before the excerpt was looked at.
test('articleDescription: a cut description whose first sentence is thin gives way to a fuller whole text', () => {
  const rbiExcerpt = "RBI's new AI guidance for financial institutions is advisory, not binding, raising concerns about uneven customer protection and accountability as AI use expands."
  const rbiCut = 'RBI ai guidance for the financial sector is voluntary, not compulsory. The framework sets out principles on fairness, oversight and data security for banks and other…'
  assert.ok(rbiCut.startsWith('RBI ai guidance for the financial sector is voluntary, not compulsory.'))
  assert.equal(articleDescription({ seoDescription: rbiCut, excerpt: rbiExcerpt }), rbiExcerpt)
  assert.equal(
    articleDescription({
      seoDescription: 'Retail inflation rose to 6.17% in November, driven by soaring food prices. Food inflation climbed to 8.7% as onions, sugar and edible oils became costlier across Indian cities and…',
      excerpt: 'Retail inflation hit 6.17% in November, led by sharp increases in food prices like onions and sugar. Further RBI rate hikes may follow if price pressures persist.',
    }),
    'Retail inflation hit 6.17% in November, led by sharp increases in food prices like onions and sugar.',
  )
  // Nothing clearly fuller to offer (no excerpt, or less than 20 characters more): the whole sentence of the cut description stays.
  const first = 'Retail inflation rose to 6.17% in November, driven by soaring food prices.'
  const cut = first + ' Food inflation climbed to 8.7% as onions, sugar and edible oils became costlier across Indian cities and…'
  assert.equal(articleDescription({ seoDescription: cut, excerpt: '' }), first)
  assert.equal(articleDescription({ seoDescription: cut, excerpt: 'Retail inflation rose to 6.17% in November, driven by soaring food prices today.' }), first)
  // A cut description whose whole sentences are 90+ characters is kept as before, whatever the excerpt says.
  const long = 'Maatrubhumi box office collections cross Rs 20 crore worldwide, India net at Rs 13.5 crore, with Chennai leading occupancy.'
  assert.ok(long.length >= DESC_THIN)
  assert.equal(articleDescription({ seoDescription: long + " See how Salman Khan's latest…", excerpt: long + ' It also did well overseas.' }), long)
})

test('articleDescription: complete descriptions and hand-written articles are unchanged', () => {
  const seo = 'The FBI warns AI cyberattacks are enabling hackers to breach US agencies and companies faster, raising risks for critical systems and data security.'
  assert.equal(articleDescription({ seoDescription: seo, excerpt: 'x' }), seo)
  assert.equal(articleDescription({ seoDescription: null, excerpt: 'Short hand-written summary' }), 'Short hand-written summary')
  // Nothing whole to fall back on: the cut description stays as it was.
  const cut = 'One very long sentence about the budget that runs on and on without any stop at all until the pipeline had to cut it somewhere near the end of…'
  assert.equal(articleDescription({ seoDescription: cut, excerpt: '' }), cut)
  // No SEO description and a long excerpt: its first sentences, not a cut.
  const long = 'The city council approved the new metro extension plan on Monday after a long debate. Work starts in March and should finish by the end of next year, officials said, adding that costs may rise further.'
  assert.equal(articleDescription({ excerpt: long }), 'The city council approved the new metro extension plan on Monday after a long debate.')
  assert.equal(articleDescription({ content: '<p>Only body text here.</p>' }), 'Only body text here.')
})

test('pageParam: a whole page number from 1 up, anything else is page 1', () => {
  assert.equal(pageParam(undefined), 1)
  assert.equal(pageParam(''), 1)
  assert.equal(pageParam('abc'), 1)
  assert.equal(pageParam('0'), 1)
  assert.equal(pageParam('-3'), 1)
  assert.equal(pageParam('1'), 1)
  assert.equal(pageParam('2'), 2)
  assert.equal(pageParam('2.7'), 2)
  assert.equal(pageParam(['3', '4']), 3)
  assert.equal(pageParam('1e9'), 10_000)
})

test('pagedUrl: page 1 is the bare URL, later pages add ?page=N', () => {
  const u = 'https://newsedition.in/author/abc/sanjay-kumar'
  assert.equal(pagedUrl(u, 1), u)
  assert.equal(pagedUrl(u, 2), `${u}?page=2`)
  assert.equal(pagedUrl('/author/abc/sanjay-kumar', 5), '/author/abc/sanjay-kumar?page=5')
})

test('authorDescription: the bio when it fits, whole sentences of a long one, else a plain line', () => {
  assert.equal(authorDescription('Gaurav', null), 'Read all articles published by Gaurav on NewsEdition: latest news, analysis and reports.')
  assert.equal(authorDescription('Rinki Gautam', 'Entertainment reporter'), 'Entertainment reporter')
  // Sanjay Kumar's bio (6 Dec 2026): first sentence too short alone, second too long -> plain line, not a cut.
  const sanjay = 'Journalism is my passion. I have an instinct for understanding the pulse of the news and am always striving to explore new ideas and do something new every single day for the readers of this site.'
  assert.equal(authorDescription('Sanjay Kumar', sanjay), 'Read all articles published by Sanjay Kumar on NewsEdition: latest news, analysis and reports.')
  const long = 'Covers courts and crime in Haryana for NewsEdition since 2024, from Gurugram and Chandigarh. Before that she reported for regional papers on farm policy, water and power for many years.'
  assert.equal(authorDescription('Aastha', long), 'Covers courts and crime in Haryana for NewsEdition since 2024, from Gurugram and Chandigarh.')
})

test('Haryana News contentLocation names the district town in the headline, else the summary, else the state (20 Dec 2026)', () => {
  // Live headline of 16 Dec 2026: a Delhi toll story about the Gurugram border.
  const toll = newsArticleJsonLd({
    slug: 's', title: 'Delhi’s barrier-free toll system faces payment glitches at Gurugram borders',
    category: { name: 'Haryana News', slug: 'haryana-news' },
  })
  assert.deepEqual(toll.contentLocation, {
    '@type': 'City', name: 'Gurugram',
    containedInPlace: { '@type': 'AdministrativeArea', name: 'Haryana', containedInPlace: { '@type': 'Country', name: 'India' } },
  })
  assert.equal(haryanaTownIn('Gurgaon metro work', null)?.name, 'Gurugram')
  assert.equal(haryanaTownIn('Nipah advisory issued', 'Two deaths in Sirsa and Hissar')?.name, 'Sirsa')
  assert.equal(haryanaTownIn('Sonepat and Rohtak roads shut')?.name, 'Sonipat')
  assert.equal(haryanaTownIn('Ex-sarpanch held in Mahendragarh')?.name, 'Narnaul')
  // Chandigarh is a Union Territory, not part of Haryana.
  const chd = contentLocationFor('haryana-news', 'Chandigarh MC accountant denied bail in IDFC fund case') as Record<string, unknown>
  assert.equal(chd.name, 'Chandigarh')
  assert.deepEqual(chd.containedInPlace, { '@type': 'Country', name: 'India' })
  // No town, or a word that only contains a town's letters: the state.
  assert.equal(contentLocationFor('haryana-news', 'Jindal Steel expands plant', 'State cabinet meets')?.name, 'Haryana')
  assert.equal(haryanaTownIn('Jindal Steel expands plant'), null)
  // Other sections get no place, even when a Haryana town is named.
  assert.equal(contentLocationFor('india', 'Gurugram building collapse'), null)
})
