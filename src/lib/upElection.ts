/**
 * The Uttar Pradesh election 2027 page (/up-election-2027; weekly improvement round, 1 Jan 2027). Other news sites keep one
 * lasting page per big story; ours sent every tag to /search, which Google does not index, so our UP election stories did not
 * support each other. This page lists them all and answers what a voter asks first.
 *
 * The facts are few and dated. STATUS_CHECKED_ON is the day a person or the weekly round last checked them against the source; once
 * it is more than STATUS_MAX_DAYS old, the page stops showing the facts that move (so it can never show a stale date as news) and
 * keeps the story list and the steps. Pure and unit-tested.
 */
export const UP_ELECTION_PATH = '/up-election-2027'
export const STATUS_CHECKED_ON = '2027-01-01'
export const STATUS_MAX_DAYS = 14

export interface ElectionFact {
  label: string
  value: string
}

/** Facts that move. Sources: the UP Chief Electoral Officer's revised schedule (10 Nov 2026) and the Commission's own notices. */
export const MOVING_FACTS: ElectionFact[] = [
  { label: 'Final voter list', value: 'Scheduled for 4 January 2027, in the revised schedule of the state’s Chief Electoral Officer' },
  { label: 'Polling dates', value: 'Not announced yet. The Election Commission of India sets the dates and the number of phases' },
]

/** Facts that do not move before the polls. */
export const FIXED_FACTS: ElectionFact[] = [
  { label: 'Seats', value: '403 in the Legislative Assembly; 202 make a majority' },
  { label: 'Who can vote', value: 'Citizens who are 18 or older on the qualifying date (1 January 2027) and are on the voter list' },
]

export function statusFresh(now: Date = new Date(), checkedOn = STATUS_CHECKED_ON): boolean {
  const age = now.getTime() - Date.parse(`${checkedOn}T00:00:00+05:30`)
  return age >= 0 && age <= (STATUS_MAX_DAYS + 1) * 86_400_000
}

export interface VoterStep {
  title: string
  text: string
  link?: { label: string; href: string }
}

/** How to check your name, on the Commission's own sites only. */
export const VOTER_STEPS: VoterStep[] = [
  {
    title: 'Open the official search',
    text: 'Use only the Election Commission’s own site. It is free and never asks for a payment or a bank detail.',
    link: { label: 'electoralsearch.eci.gov.in', href: 'https://electoralsearch.eci.gov.in/' },
  },
  { title: 'Search for your entry', text: 'Search with the EPIC number on your voter card, or with your details. Choose Uttar Pradesh as the state.' },
  { title: 'Check every detail', text: 'Match the name, age, address and polling station with your voter card, and keep the part number and serial number.' },
  {
    title: 'If your name is missing or wrong',
    text: 'Apply on the voters’ portal: Form 6 to be added as a new voter, Form 8 to correct an entry or move it to a new address.',
    link: { label: 'voters.eci.gov.in', href: 'https://voters.eci.gov.in/' },
  },
]

const UP_RE = /\b(uttar pradesh|lucknow|akhilesh|yogi|adityanath|mayawati|samajwadi|azam khan|keshav (?:prasad )?maurya|brajesh pathak|shivpal|rajbhar|up (?:assembly|election|elections|poll|polls|voter|voters|cm|chief minister|bjp|congress|sir)|ayodhya|varanasi|gorakhpur|prayagraj|kanpur|meerut|agra|noida|rampur|moradabad|bareilly|aligarh)\b/i
const UP_CASED_RE = /\bUP\b|\bBSP\b|\bRLD\b/
const ELECTION_RE = /\b(election|elections|electoral|poll|polls|polling|voter|voters|vote|votes|candidate|candidates|ticket|tickets|seat|seats|seat-sharing|alliance|campaign|rally|manifesto|constituency|assembly)\b/i

export interface StoryText {
  title: string
  tags?: string[] | null
  excerpt?: string | null
}

/** A story about the UP assembly election: Uttar Pradesh and an election word, both in the headline, tags or summary. */
export function isUpElectionStory(a: StoryText): boolean {
  const text = `${a.title} ${(a.tags ?? []).join(' ')} ${a.excerpt ?? ''}`
  return (UP_RE.test(text) || UP_CASED_RE.test(text)) && ELECTION_RE.test(text)
}

/** Fewer stories than this: the page stays out of Google's index until there is enough on it. */
export const MIN_STORIES_TO_INDEX = 4
