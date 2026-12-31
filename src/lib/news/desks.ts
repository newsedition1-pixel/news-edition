/**
 * Desks: which author account publishes which category, and how a story is sorted into a category.
 *
 * Owner decision (20 Nov 2026): every category is published under a fixed author account.
 * Pure data + helpers (no server-only import) so it can be unit-tested.
 */

export interface Desk {
  /** Name of the author account, matched case-insensitively against `user.name`. */
  authorName: string
  /** Category slugs this author publishes. */
  slugs: string[]
}

/**
 * State sections added on 24 Dec 2026 (owner: "iske jaise Delhi, Maharastra, Karnataka, Tamil Nadu and Kerala add krdo"). Built like
 * Haryana: a category under State (the schedule creates it when it is missing, scheduler.ts `ensureStateSections`), in the normal
 * rotation and the normal daily budget (NEWS_DAILY_CAP); each has its own author (DESKS below). The slug ends in "-news" like haryana-news.
 */
export const NEW_STATE_SECTIONS: { slug: string; name: string; description: string }[] = [
  { slug: 'delhi-news', name: 'Delhi', description: 'Latest Delhi news: the Delhi government, Delhi Police, courts, civic bodies, metro, traffic, air quality and every part of the city.' },
  { slug: 'maharashtra-news', name: 'Maharashtra', description: 'Latest Maharashtra news from Mumbai, Pune, Nagpur, Thane, Nashik and every district: state government, politics, civic and city updates.' },
  { slug: 'karnataka-news', name: 'Karnataka', description: 'Latest Karnataka news from Bengaluru, Mysuru, Mangaluru, Hubballi and every district: state government, politics, civic and city updates.' },
  { slug: 'tamil-nadu-news', name: 'Tamil Nadu', description: 'Latest Tamil Nadu news from Chennai, Coimbatore, Madurai, Tiruchirappalli and every district: state government, politics, civic and city updates.' },
  { slug: 'kerala-news', name: 'Kerala', description: 'Latest Kerala news from Thiruvananthapuram, Kochi, Kozhikode, Thrissur and every district: state government, politics, civic and city updates.' },
]
export const NEW_STATE_SLUGS: string[] = NEW_STATE_SECTIONS.map((s) => s.slug)

/** Menu names without "News" (owner 24 Dec 2026: "Isme News word remove krdo"). Only the name changes; the address stays. */
export const STATE_SECTION_RENAMES: { slug: string; from: string; to: string }[] = [
  { slug: 'haryana-news', from: 'Haryana News', to: 'Haryana' },
  { slug: 'uttar-pradesh-news', from: 'Uttar Pradesh News', to: 'Uttar Pradesh' },
]

export const DESKS: Desk[] = [
  // Owner decision (23 Dec 2026): the new Uttar Pradesh section (under State, like Haryana News) goes out under Amit Gautam.
  // Owner 24 Dec 2026: the five new state sections are shared out among the authors, not all under Sanjay Kumar ("Sirf sanjay se
  // byline nhi jaaye devide krdo baaki author me"): Delhi Amit Gautam, Maharashtra Rinki Gautam, Karnataka Gaurav,
  // Tamil Nadu News Edition Desk, Kerala Sanjay Kumar.
  { authorName: 'Amit Gautam', slugs: ['india', 'business', 'uttar-pradesh-news', 'delhi-news'] },
  { authorName: 'News Edition Desk', slugs: ['world', 'politics', 'tamil-nadu-news'] },
  // "Haryana News" is the state-level section of the site, so it goes with State.
  { authorName: 'Sanjay Kumar', slugs: ['state', 'governance', 'haryana-news', 'kerala-news'] },
  { authorName: 'Rinki Gautam', slugs: ['entertainment', 'maharashtra-news'] },
  // Owner decision (24 Nov 2026): the new Sports and Technology categories are published under Gaurav.
  // The name must match the account exactly (after trimming and ignoring case): "GAURAV" is a different
  // account from "Gaurav Kumar".
  { authorName: 'Gaurav', slugs: ['sports', 'technology', 'karnataka-news'] },
]

/** Fixed order used to break ties when several categories are equally due. */
export const SCHEDULE_SLUGS: string[] = ['india', 'business', 'world', 'politics', 'entertainment', 'governance', 'state', 'haryana-news', 'uttar-pradesh-news', ...NEW_STATE_SLUGS, 'sports', 'technology']

/** The Uttar Pradesh section (owner 23 Dec 2026). It has its own lane in the schedule (lib/news/upDesk.ts), not the normal rotation. */
export const UP_SLUG = 'uttar-pradesh-news'

export function normalizeName(name: string): string {
  return name.trim().replace(/\s+/g, ' ').toLowerCase()
}

export function deskForSlug(slug: string): Desk | null {
  return DESKS.find((d) => d.slugs.includes(slug)) ?? null
}

/**
 * Should an article's byline move when its category changes from `fromSlug` to `toSlug`? Only when the byline is the old
 * category's desk (an article an editor wrote under their own name keeps it) and the new category has a desk. Returns the
 * new desk's author name, or null to keep the byline.
 */
export function bylineAfterMove(currentAuthorName: string | null | undefined, fromSlug: string | null | undefined, toSlug: string | null | undefined): string | null {
  const to = toSlug ? deskForSlug(toSlug) : null
  if (!to) return null
  const from = fromSlug ? deskForSlug(fromSlug) : null
  if (!from || !currentAuthorName) return null
  if (normalizeName(currentAuthorName) !== normalizeName(from.authorName)) return null
  return normalizeName(from.authorName) === normalizeName(to.authorName) ? null : to.authorName
}

export interface AuthorCandidate {
  id: string
  name: string
  role: string | null
  banned: boolean | null
  createdAt: Date | string
}

const ROLE_RANK: Record<string, number> = { owner: 0, admin: 1 }

/**
 * The account to publish under for an author name. Several accounts can share a name (the site has
 * two "Amit Gautam"), so prefer the owner, then an admin, then the oldest account. Banned accounts
 * are never used. Returns null when there is no such account.
 */
export function pickAuthorId(candidates: AuthorCandidate[], authorName: string): string | null {
  const want = normalizeName(authorName)
  const matches = candidates
    .filter((c) => normalizeName(c.name) === want && !c.banned)
    .sort((a, b) => {
      const ra = ROLE_RANK[a.role ?? ''] ?? 2
      const rb = ROLE_RANK[b.role ?? ''] ?? 2
      if (ra !== rb) return ra - rb
      return new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
    })
  return matches[0]?.id ?? null
}

// ─── Sorting a story into a category ───────────────────────────────────────────

const RULES: Record<string, RegExp[]> = {
  entertainment: [
    /\b(bollywood|tollywood|kollywood|film|films|movie|movies|cinema|actor|actress|box office|trailer|teaser|ott|web series|netflix|prime video|jiocinema|hotstar|singer|album|concert|celebrity|celebrities|director|screenplay|sequel|biopic|grammy|oscar|oscars|bigg boss|reality show|television|tv show|serial)\b/i,
  ],
  business: [
    /\b(sensex|nifty|stock|stocks|shares|share price|market|markets|rbi|reserve bank|gdp|inflation|rupee|economy|economic|earnings|profit|revenue|ipo|sebi|tax|gst|bank|banks|banking|loan|startup|startups|trade|tariff|tariffs|exports|imports|crude|oil prices|gold|silver|investors|investment|mutual fund|company|companies|merger|acquisition|fiscal|budget|insurance|brokerage|bond|bonds|auto sales)\b/i,
    // Daily price roundups (16 Dec 2026): a gold-price story whose summary lists five cities was filed under State.
    /\b(gold price|gold prices|gold rate|gold rates|silver price|silver prices|petrol price|petrol prices|diesel price|diesel prices|fuel price|fuel prices)\b/i,
    // Trade deals and exporters (weekly SEO run 27 Dec 2026): "Govt to Start FTA Utilisation Outreach for Exporters from January 5" had no
    // Business word, so one export hub in its summary ("hubs like Bhadohi and Tirupur") filed a national story under Uttar Pradesh.
    /\b(fta|ftas|free trade agreement|free trade agreements|free trade deal|free trade deals|exporter|exporters|importer|importers|export promotion)\b/i,
  ],
  world: [
    /\b(u\.s\.|usa|united states|china|chinese|russia|russian|ukraine|gaza|israel|iran|iraq|syria|pakistan|bangladesh|sri lanka|nepal|afghanistan|taiwan|japan|south korea|north korea|europe|european|eu|nato|united nations|uk|britain|british|france|germany|canada|australia|trump|putin|xi jinping|zelensky|netanyahu|white house|kremlin|beijing|washington|london|brussels|middle east|africa|latin america|international|global|vietnam|hanoi|indonesia|jakarta|malaysia|singapore|thailand|philippines|myanmar|cambodia|turkey|türkiye|turkiye|ankara|istanbul|antalya|egypt|saudi|saudi arabia|uae|dubai|abu dhabi|qatar|kuwait|oman|yemen|lebanon|jordan|brazil|mexico|argentina|chile|colombia|peru|venezuela|cuba|nigeria|kenya|ethiopia|sudan|south africa|italy|spain|portugal|poland|sweden|norway|denmark|finland|switzerland|netherlands|belgium|austria|greece|ireland|new zealand|tokyo|seoul|paris|berlin|rome|madrid|moscow|kyiv|kiev|tehran|islamabad|lahore|karachi|dhaka|kathmandu|colombo|kabul|cop\d+|g7|g20|brics|imf|world bank|nato|asean|michigan|california|texas|new york|florida|chicago|los angeles|toronto|sydney|melbourne)\b/i,
    // 16 Dec 2026 (repeated/misfiled stories check): demonyms, plurals and places the first list misses. Without them a
    // Serbian factory blast and the death of "the longest-lived Briton" had no keyword hit and fell to India, and a New
    // South Wales court case went to Governance on the word "court".
    /\b(americans?|canadians?|mexicans?|brazilians?|argentines?|britons?|scottish|welsh|irish|germans?|french|italians?|spaniards?|spanish|portuguese|dutch|belgians?|swiss|austrians?|swedes?|swedish|norwegians?|danish|finnish|polish|greeks?|russians|ukrainians?|belarusians?|serbs?|serbians?|croats?|croatians?|bosnians?|romanians?|bulgarians?|hungarians?|czechs?|slovaks?|turks|turkish|israelis?|palestinians?|iranians?|iraqis?|syrians?|lebanese|jordanians?|egyptians?|saudis|emiratis?|qataris?|yemenis?|afghans?|pakistanis?|bangladeshis?|nepalis?|nepalese|sri lankans?|maldivians?|bhutanese|burmese|thais?|vietnamese|indonesians?|malaysians?|singaporeans?|filipinos?|japanese|koreans?|taiwanese|australians?|new zealanders?|kiwis|africans?|nigerians?|kenyans?|ethiopians?|europeans|serbia|croatia|bosnia|kosovo|albania|montenegro|north macedonia|romania|bulgaria|hungary|czech republic|czechia|slovakia|slovenia|belarus|lithuania|latvia|estonia|moldova|armenia|azerbaijan|kazakhstan|uzbekistan|kyrgyzstan|tajikistan|turkmenistan|mongolia|iceland|luxembourg|cyprus|malta|morocco|algeria|tunisia|libya|ghana|senegal|uganda|tanzania|rwanda|congo|zimbabwe|zambia|somalia|cameroon|angola|mozambique|namibia|botswana|ecuador|bolivia|paraguay|uruguay|haiti|jamaica|guatemala|honduras|panama|fiji|papua new guinea|laos|brunei|maldives|bhutan|palestine|west bank|hamas|hezbollah|houthis?|taliban|england|scotland|wales|northern ireland|belgrade|warsaw|prague|budapest|vienna|athens|lisbon|dublin|amsterdam|stockholm|oslo|copenhagen|helsinki|geneva|zurich|cairo|riyadh|doha|jerusalem|tel aviv|beirut|damascus|baghdad|manila|bangkok|kuala lumpur|hong kong|shanghai|taipei|osaka|miami|boston|seattle|san francisco|las vegas|atlanta|vancouver|montreal|ottawa|auckland|wellington|perth|brisbane|new south wales|nsw|queensland|nairobi|lagos|johannesburg|cape town|caribbean|scandinavia|balkans)\b/i,
  ],
  politics: [
    /\b(bjp|congress|aap|tmc|shiv sena|ncp|rjd|jdu|sp|bsp|dmk|aiadmk|opposition|election|elections|poll|polls|campaign|lok sabha|rajya sabha|parliament|mp|mps|mla|mlas|minister|ministers|cabinet|prime minister|modi|rahul gandhi|kejriwal|amit shah|party|parties|coalition|manifesto|rally|vote|voters|voting|bypoll|seat sharing|speaker|resignation|ally|allies)\b/i,
  ],
  governance: [
    /\b(scheme|schemes|policy|policies|ministry|notification|guidelines|regulation|regulations|bill|amendment|ordinance|supreme court|high court|court|judgment|verdict|tribunal|rti|municipal|corporation|panchayat|public service|welfare|subsidy|pension|ration|aadhaar|digital india|smart city|infrastructure|rules|compliance|audit|cag|commission|bureaucrat|ias|civil services|administration|government)\b/i,
  ],
  'haryana-news': [/\b(haryana|gurugram|gurgaon|faridabad|rohtak|hisar|panipat|karnal|ambala|sonipat|sonepat|yamunanagar|kurukshetra|bhiwani|jind|sirsa|rewari|chandigarh|saini|khattar)\b/i],
  // Uttar Pradesh (23 Dec 2026): its districts' towns, its capital and the leaders whose names alone place a story in UP.
  'uttar-pradesh-news': [
    /\b(uttar pradesh|lucknow|noida|greater noida|ghaziabad|kanpur|agra|varanasi|banaras|benaras|prayagraj|allahabad|meerut|gorakhpur|ayodhya|mathura|vrindavan|bareilly|aligarh|moradabad|jhansi|saharanpur|muzaffarnagar|firozabad|shahjahanpur|azamgarh|ballia|mirzapur|sultanpur|amethi|rae ?bareli|unnao|hardoi|sitapur|lakhimpur kheri|lakhimpur|bahraich|gonda|deoria|kushinagar|jaunpur|ghazipur|etawah|mainpuri|kannauj|farrukhabad|budaun|pilibhit|bulandshahr|hapur|shamli|baghpat|bijnor|amroha|sambhal|hathras|etah|kasganj|auraiya|jalaun|chitrakoot|kaushambi|bhadohi|chandauli|sonbhadra|mau|maharajganj|siddharthnagar|shravasti|ambedkar nagar|barabanki|jewar|yogi adityanath|adityanath|akhilesh yadav|akhilesh|mayawati|samajwadi party|keshav prasad maurya|brajesh pathak|azam khan|dimple yadav|yamuna expressway|ganga expressway|purvanchal expressway)\b/i,
  ],
  // State sections of 24 Dec 2026. Only words that place a story in that state: a bare "Delhi" is also every national story
  // datelined New Delhi, so the Delhi section needs a Delhi body, place or office. Team names (Mumbai Indians, Chennai Super Kings,
  // Kerala Blasters ...) are left to Sports.
  'delhi-news': [
    /\b(delhi (?:government|govt|police|cm|chief minister|assembly|metro|high court|hc|airport|traffic|pollution|air|aqi|university|jal board|mayor|lg|lieutenant governor|fire service|transport|bjp|aap|congress|elections?|budget|schools?|hospitals?)|delhi's (?:air|aqi|pollution|government|police|roads)|delhiites|mcd|dda|ndmc|rekha gupta|connaught place|chandni chowk|karol bagh|lajpat nagar|dwarka|rohini|saket|okhla|mehrauli|shahdara|janakpuri|vasant kunj|seelampur|jahangirpuri|mukherjee nagar|anand vihar)\b/i,
  ],
  'maharashtra-news': [
    /\b(maharashtra|maharashtrian|mumbai(?! indians| city fc)|navi mumbai|thane|pune|pimpri|chinchwad|nagpur|nashik|aurangabad|chhatrapati sambhajinagar|kolhapur|solapur|satara|sangli|palghar|raigad|ratnagiri|latur|nanded|jalgaon|akola|ahmednagar|ahilyanagar|devendra fadnavis|fadnavis|eknath shinde|ajit pawar|uddhav thackeray|raj thackeray|sharad pawar|supriya sule|bmc|brihanmumbai|mns|mantralaya|bandra|andheri|dharavi|marathwada|vidarbha|konkan)\b/i,
  ],
  'karnataka-news': [
    /\b(karnataka|(?<!challengers )bengaluru(?! fc)|(?<!challengers )bangalore|mysuru|mysore|mangaluru|mangalore|hubballi|hubli|dharwad|belagavi|belgaum|kalaburagi|gulbarga|ballari|bellary|shivamogga|shimoga|tumakuru|udupi|davanagere|vijayapura|siddaramaiah|d\.? ?k\.? shivakumar|bbmp|yediyurappa|vidhana soudha|namma metro|kodagu|coorg|chikkamagaluru)\b/i,
  ],
  'tamil-nadu-news': [
    /\b(tamil nadu|chennai(?! super kings)|coimbatore|madurai|tiruchirappalli|trichy|tirunelveli|vellore|erode|thoothukudi|tuticorin|thanjavur|kanyakumari|ooty|hosur|kanchipuram|cuddalore|m\.? ?k\.? stalin|udhayanidhi stalin|udhayanidhi|edappadi palaniswami|palaniswami|tvk|tamilaga vettri kazhagam|dmk|aiadmk|fort st\.? george)\b/i,
  ],
  'kerala-news': [
    /\b(kerala(?! blasters)|thiruvananthapuram|trivandrum|kochi|cochin|ernakulam|kozhikode|calicut|thrissur|kannur|kollam|alappuzha|alleppey|palakkad|malappuram|kottayam|idukki|wayanad|munnar|sabarimala|pinarayi vijayan|keralites|kasaragod|pathanamthitta)\b/i,
  ],
  state: [
    /\b(state government|chief minister|punjab|uttar pradesh|bihar|maharashtra|gujarat|rajasthan|madhya pradesh|karnataka|kerala(?! blasters)|tamil nadu|telangana|andhra pradesh|odisha|west bengal|assam|jharkhand|chhattisgarh|uttarakhand|himachal|goa|kashmir|jammu|manipur|meghalaya|tripura|mumbai(?! indians| city fc)|pune|lucknow|patna|jaipur|bhopal|(?<!challengers )bengaluru(?! fc)|(?<!challengers )bangalore|chennai(?! super kings)|hyderabad|kolkata|ahmedabad|district|collector|municipality)\b/i,
  ],
  india: [/\b(india|indian|indians|new delhi|delhi|national|centre|union government|isro|army|indian army|railways|railway|monsoon|weather|flood|accident)\b/i],
  // Sports and Technology (24 Nov 2026). Words that also mean something else in ordinary news are left out on
  // purpose ("match", "goal", "final", "medal", "internet", "drone", "cyber", bare "technology"): a wrong hit files
  // a story under Gaurav's desk, and the headline counts double.
  sports: [
    /\b(cricket|cricketer|cricketers|ipl|bcci|icc|t20|t20i|odi|odis|test match|test series|ranji|wicket|wickets|innings|batter|batters|batsman|bowler|bowlers|football|footballer|footballers|fifa|uefa|premier league|la liga|champions league|indian super league|tennis|wimbledon|grand slam|hockey|kabaddi|badminton|basketball|nba|nfl|baseball|rugby|olympic|olympics|olympian|olympians|paralympic|paralympics|commonwealth games|asian games|world cup|athlete|athletes|athletics|medallist|medalist|wrestler|wrestlers|wrestling|boxer|boxers|golf|chess|grandmaster|formula 1|formula one|f1|grand prix|motogp|marathon|tournament|tournaments|trophy|goalkeeper|striker|midfielder|semi-?finals?|quarter-?finals?|sports|sport|sportsperson)\b/i,
  ],
  technology: [
    // "AI" followed by a number is an Air India flight code (AI-171), not artificial intelligence.
    /\b(artificial intelligence|ai(?![-\s]?\d)|generative ai|machine learning|chatgpt|openai|anthropic|chatbot|chatbots|deepfake|deepfakes|software|hardware|app|apps|smartphone|smartphones|iphone|android|ios|samsung|google|microsoft|apple|nvidia|qualcomm|whatsapp|semiconductor|semiconductors|chip|chips|chipmaker|chipmakers|gpu|processor|laptop|laptops|gadget|gadgets|smartwatch|5g|6g|broadband|cybersecurity|cyberattack|cyberattacks|ransomware|malware|hacker|hackers|data breach|data centre|data centres|data center|data centers|cloud computing|quantum computing|quantum|robot|robots|robotics|big tech|tech giant|tech giants|tech company|tech companies|tech firm|tech firms|tech stocks|tech sector|tech industry)\b/i,
  ],
}

/**
 * Tie-break priority when two categories score the same: the more specific one wins. Sports and Technology
 * come right after Haryana News, so a story that fits one of them equally well as a general category
 * ("India beat Australia in the third T20I", "US tightens AI chip exports to China") goes to them.
 */
// The five state sections of 24 Dec 2026 come after Entertainment, so a film or cricket story that names Chennai or Mumbai stays
// with Entertainment or Sports on a tie, and before the general home desks, so a Pune or Kochi story goes to its state.
const PRIORITY = ['haryana-news', 'uttar-pradesh-news', 'sports', 'technology', 'entertainment', ...NEW_STATE_SLUGS, 'business', 'world', 'governance', 'politics', 'state', 'india']

export interface StoryText {
  title: string
  summary?: string
  publisherKeys?: string[]
}

const WORLD_ONLY_PUBLISHERS = new Set(['bbc', 'al-jazeera'])

/**
 * Words that tie a story to India. A story that names a foreign country or city and none of these is a world
 * story, even when an Indian publisher carries it and it also says "accident", "court" or "minister" (24 Nov audit:
 * a Vietnam blast, an Indonesia factory fire and COP31 landed in India, a Michigan lawsuit in Governance).
 */
const INDIA_RX = new RegExp(
  [
    String.raw`\b(india|indian|indians|new delhi|delhi|union government|isro|indian army|lok sabha|rajya sabha|bjp|congress|aap|modi|rahul gandhi|kejriwal|amit shah|rbi|sebi|rupee|rupees|crore|lakh)\b`,
    RULES['haryana-news'][0].source,
    RULES['uttar-pradesh-news'][0].source,
    ...NEW_STATE_SLUGS.map((slug) => RULES[slug][0].source),
    RULES.state[0].source.replace('|district|collector|municipality', ''),
  ].join('|'),
  'i'
)
const DOMESTIC_DESKS = new Set(['india', 'governance', 'politics', 'state'])

/**
 * Headline keywords count double. Since 16 Dec 2026 each category counts distinct keywords, at most
 * `TITLE_CAP` in the headline and `SUMMARY_CAP` in the summary, so a summary that lists five cities ("Gold prices
 * steady in Mumbai, Chennai, Kolkata ...") cannot outweigh what the headline is about.
 */
export const TITLE_CAP = 3
export const SUMMARY_CAP = 2

/**
 * Desks that need more than one summary word (16 Dec 2026): "children can safely join outdoor sports" filed an
 * asthma and air-pollution story under Sports. A headline hit, or two different summary keywords, are needed.
 */
const SPECIALIST_DESKS = new Set(['sports', 'technology', 'entertainment'])

function distinctHits(text: string, rxs: RegExp[]): number {
  const seen = new Set<string>()
  for (const rx of rxs) for (const m of text.matchAll(new RegExp(rx.source, 'gi'))) seen.add(m[0].toLowerCase())
  return seen.size
}

/** Every category with a keyword hit, best first; ties go by `PRIORITY`. `titleScore` is the headline's part. */
export function categoryScores(story: StoryText): { slug: string; score: number; titleScore: number }[] {
  const title = story.title ?? ''
  const summary = story.summary ?? ''
  return PRIORITY.map((slug, order) => {
    const rxs = RULES[slug] ?? []
    const titleScore = Math.min(distinctHits(title, rxs), TITLE_CAP) * 2
    const score = titleScore + Math.min(distinctHits(summary, rxs), SUMMARY_CAP)
    return { slug, score, titleScore, order }
  })
    .filter((x) => x.score > 0 && (x.titleScore > 0 || x.score >= 2 || !SPECIALIST_DESKS.has(x.slug)))
    .sort((a, b) => b.score - a.score || a.order - b.order)
    .map(({ slug, score, titleScore }) => ({ slug, score, titleScore }))
}

/** Desks a UP headline is taken from; Haryana, Sports, Technology, Entertainment and World keep their stories. */
const UP_TAKES_FROM = new Set(['india', 'governance', 'politics', 'state', 'business'])
/** "UP" or "U.P." as a word in a headline (case-sensitive, so the English word "up" does not count). */
const UP_ABBR_RE = /(?<![A-Za-z.])(?:UP|U\.P\.)(?![A-Za-z])/

/** Does the headline name Uttar Pradesh (a place, a leader, or "UP")? */
export function upInHeadline(title: string): boolean {
  return RULES[UP_SLUG].some((rx) => rx.test(title)) || UP_ABBR_RE.test(title)
}

/** Categories that keep their own desk even when only BBC / Al Jazeera carry the story. */
const FOREIGN_KEEPS_OWN_DESK = new Set(['entertainment', 'sports', 'technology'])

/**
 * Which category a story belongs to, by keywords in its headline (counted double) and summary.
 * Stories with no keyword hit go to India, except that BBC / Al Jazeera-only stories go to World.
 */
/** Home sections a story about an Indian place can go to instead of World. */
const HOME_SECTIONS = new Set([...DOMESTIC_DESKS, 'haryana-news', UP_SLUG, ...NEW_STATE_SLUGS])

/**
 * 31 Dec 2026 (night quality watch): "Jaipur Police Call American Accused 'Extremely Cunning', Extend Custody" tied World (on
 * "American") with State (on "Jaipur") and went to World, which comes first on a tie. When the headline names an Indian place,
 * a home section that scores as high as World takes the story. Only a place counts: "Indian" alone does not, so a
 * diaspora story abroad stays in World.
 */
function homeOverWorld(story: StoryText, scores: { slug: string; score: number }[]): string | null {
  const title = story.title ?? ''
  const namesPlace = [RULES.state[0], RULES['haryana-news'][0], ...RULES[UP_SLUG], ...NEW_STATE_SLUGS.map((slug) => RULES[slug][0])].some((rx) => rx.test(title))
  if (scores[0]?.slug !== 'world' || !namesPlace) return null
  return scores.find((x) => HOME_SECTIONS.has(x.slug) && x.score >= scores[0].score)?.slug ?? null
}

export function classifyStory(story: StoryText): string {
  const ranked = categoryScores(story)
  const best = homeOverWorld(story, ranked) ?? ranked[0]?.slug ?? null
  const keys = story.publisherKeys ?? []
  const foreignOnly = keys.length > 0 && keys.every((k) => WORLD_ONLY_PUBLISHERS.has(k))
  if (!best) return foreignOnly ? 'world' : 'india'
  // A foreign-only story that merely mentions "market" or "minister" is still a world story, but a foreign
  // football or AI story is still a sports or technology story.
  if (foreignOnly && !FOREIGN_KEEPS_OWN_DESK.has(best)) return 'world'
  const text = `${story.title ?? ''} ${story.summary ?? ''}`
  const foreign = RULES.world.some((rx) => rx.test(text)) && !INDIA_RX.test(text)
  if (DOMESTIC_DESKS.has(best) && foreign) return 'world'
  // Uttar Pradesh (owner 23 Dec 2026): a story whose headline names a UP place or leader goes to the UP section rather than to a
  // general home desk (Politics, State, Governance, India, Business), so UP news and UP leaders' statements land in one place.
  if (best !== UP_SLUG && UP_TAKES_FROM.has(best) && upInHeadline(story.title ?? '')) return UP_SLUG
  // 16 Dec 2026: "Belgium's Prime Minister resigns after budget stalemate" tied Business and World on "budget" and went
  // to Business. A foreign story with no Indian link whose World score is as high as its Business score is world news.
  if (best === 'business' && foreign) {
    const scores = categoryScores(story)
    const of = (slug: string) => scores.find((x) => x.slug === slug)?.score ?? 0
    if (of('world') >= of('business')) return 'world'
  }
  return best
}

/**
 * Other categories a story also fits (a keyword hit, but not the best one), best first. Used only to
 * fill a category that has had no article for a day: the story is then published there instead.
 * Since 16 Dec 2026 the other category must be named in the headline: a summary word alone ("children can join
 * outdoor sports") put an asthma story under Sports.
 */
export function alternativeCategories(story: StoryText, limit = 2): string[] {
  const chosen = classifyStory(story)
  return categoryScores(story)
    .filter((x) => x.slug !== chosen && x.titleScore > 0)
    .map((x) => x.slug)
    .slice(0, limit)
}

/** How much plain article text the final category check reads after the headline and excerpt. */
export const REFILE_TEXT_CHARS = 1500
/** The written article's own category must beat the planned one by this many points before it is moved... */
export const REFILE_MARGIN = 2
/** ...and the planned category may score at most this much on the written text (it is barely mentioned). */
export const REFILE_PLANNED_MAX = 1

/**
 * The final category check on the WRITTEN article (16 Dec 2026). The schedule picks a category from the publishers'
 * headline and feed summary, which can be thin ("Barcelona team bus attacked by Zaragoza fans" has no keyword at all).
 * The finished article says much more. Returns the category to move it to, or null to keep the planned one:
 * - World, when the planned desk is a home desk (India, Business, Governance, Politics, State) and the written text
 *   names a foreign place and nothing Indian (the same rule `classifyStory` uses);
 * - any other schedulable category only when the written text barely mentions the planned one (score <= 1) and the
 *   other wins by `REFILE_MARGIN`, so a story that fits two desks (an RBI AI rule: Technology or Business) stays put.
 */
export function refileCategory(
  written: { title: string; excerpt?: string | null; text?: string | null },
  plannedSlug: string,
  allowedSlugs: string[],
): string | null {
  const story: StoryText = { title: written.title, summary: `${written.excerpt ?? ''} ${(written.text ?? '').slice(0, REFILE_TEXT_CHARS)}` }
  const chosen = classifyStory(story)
  if (chosen === plannedSlug || !allowedSlugs.includes(chosen)) return null
  const text = `${story.title} ${story.summary}`
  if (chosen === 'world') {
    const homeDesk = DOMESTIC_DESKS.has(plannedSlug) || plannedSlug === 'business'
    const foreign = RULES.world.some((rx) => rx.test(text)) && !INDIA_RX.test(text)
    return homeDesk && foreign ? chosen : null
  }
  const scores = categoryScores(story)
  const of = (slug: string) => scores.find((x) => x.slug === slug)?.score ?? 0
  return of(plannedSlug) <= REFILE_PLANNED_MAX && of(chosen) >= of(plannedSlug) + REFILE_MARGIN ? chosen : null
}

/**
 * Places outside Uttar Pradesh that can be the setting of a story the UP lane picked by its headline (25 Dec 2026 check: "Ambedkar
 * Nagar lawyer's complaint sparks Sonia Gandhi voter list FIR" named a UP district because of where the complainant grew up, but
 * the case, the court and the police station were in Delhi). Delhi-NCR names that also cover Noida and Ghaziabad do not count.
 */
const OTHER_STATES_RE = /\b(?:punjab|bihar|gujarat|rajasthan|madhya pradesh|telangana|andhra pradesh|odisha|west bengal|assam|jharkhand|chhattisgarh|uttarakhand|himachal|goa|kashmir|jammu|manipur|meghalaya|tripura|lakshadweep|puducherry|patna|jaipur|bhopal|hyderabad|kolkata|ahmedabad|dehradun|chandigarh)\b/
const ELSEWHERE_RX = new RegExp(
  [
    String.raw`\b(?:new delhi|delhi)\b(?![- ]?(?:ncr|noida|meerut|lucknow|dehradun|ghaziabad|agra)\b)`,
    ...NEW_STATE_SLUGS.filter((slug) => slug !== 'delhi-news').map((slug) => RULES[slug][0].source),
    RULES['haryana-news'][0].source,
    OTHER_STATES_RE.source,
  ].join('|'),
  'gi',
)

/** Mentions of UP places and leaders, and of places elsewhere in India, in a written article. */
export function placeMentions(text: string): { up: number; elsewhere: number } {
  const up = (text.match(new RegExp(RULES[UP_SLUG][0].source, 'gi')) || []).length + (text.match(new RegExp(UP_ABBR_RE.source, 'g')) || []).length
  const elsewhere = (text.match(ELSEWHERE_RX) || []).length
  return { up, elsewhere }
}

/**
 * True when a written UP-lane article is really set somewhere else: other places are named at least five times and more often
 * than UP places and leaders. The UP lane then skips the story rather than file it under Uttar Pradesh.
 */
export function upSetElsewhere(text: string): boolean {
  const m = placeMentions(text)
  return m.elsewhere >= 5 && m.elsewhere > m.up
}

/** UP places and leaders a written UP-lane article needs when its headline names none (28 Dec 2026). */
export const UP_MIN_MENTIONS_WITHOUT_HEADLINE = 8

/**
 * True when a written UP-lane article is not a UP story: set elsewhere (`upSetElsewhere`), or a national story whose headline
 * names no UP place or leader and whose text names UP only in passing (27 Dec 2026 night check: a national FTA outreach story
 * went to Uttar Pradesh because Bhadohi was one of the export hubs listed).
 */
export function notUpStory(title: string, text: string): boolean {
  if (upSetElsewhere(`${title}\n${text}`)) return true
  return !upInHeadline(title) && placeMentions(text).up < UP_MIN_MENTIONS_WITHOUT_HEADLINE
}

/**
 * Categories ordered by how long ago the schedule last published in them: never-published first,
 * then the oldest. Ties keep the fixed `SCHEDULE_SLUGS` order. Slugs not in `lastPublished` are ignored.
 */
export function rotationOrder(lastPublished: Record<string, number | null>): string[] {
  const slugs = SCHEDULE_SLUGS.filter((s) => s in lastPublished)
  return slugs
    .map((slug, index) => ({ slug, index, at: lastPublished[slug] }))
    .sort((a, b) => {
      const aa = a.at ?? -Infinity
      const bb = b.at ?? -Infinity
      if (aa !== bb) return aa - bb
      return a.index - b.index
    })
    .map((x) => x.slug)
}

/**
 * The later of "last published" and "last tried" per category, so a category that was just tried
 * (even if it failed) goes behind the ones that were not.
 */
export function lastActivity(published: Record<string, number | null>, tried: Record<string, number>): Record<string, number | null> {
  const out: Record<string, number | null> = {}
  for (const [slug, at] of Object.entries(published)) {
    const t = tried[slug]
    out[slug] = at === null ? (t ?? null) : t === undefined ? at : Math.max(at, t)
  }
  return out
}
