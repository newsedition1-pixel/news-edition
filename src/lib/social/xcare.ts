/**
 * Sensitive stories on X: posted, with the care the law and good practice ask for (owner decision 18 Dec 2026: "Sensitive khabro ko mat
 * roko"). Until then every communal, sexual-violence, child-victim or suicide story was held back from the X breaking alert.
 *
 * What still holds, whatever the owner's switch:
 *   - sexual violence and a child as a victim: Indian law forbids anything that identifies the victim (Bharatiya Nyaya Sanhita s.72,
 *     POCSO Act s.23, Juvenile Justice Act s.74). The alert names nobody and no village, school or locality: it may use roles ("a woman",
 *     "a minor", "the accused", "police") and at most a big city, a state or a country (`careIssues`). Alerts carry no picture.
 *   - suicide: no method, no "committed suicide" (say "died by suicide"), and a helpline line under the alert (Tele-MANAS, the
 *     government's free 24x7 mental-health line, 14416), as press-council and WHO reporting guidance asks.
 *   - communal stories: posted, but the line names no religious group, and a story whose reports themselves cast a religious group as
 *     attackers or victims ("Muslim man lynched", "Hindu mob attacks ...") is not alerted automatically (`inflammatoryCommunal`).
 * Pure and unit-tested.
 */

export type CareKind = 'communal' | 'sexual-violence' | 'child-victim' | 'suicide'

const KINDS: { kind: CareKind; re: RegExp }[] = [
  { kind: 'communal', re: /\b(communal|mosque|masjid|temple[-\s]mosque|mandir[-\s]masjid|idgah|dargah|religious (?:clash|tension|violence|dispute)|blasphemy|sacrilege|beadbi|hate speech|cow vigilant\w*|lynch\w*)\b/i },
  { kind: 'sexual-violence', re: /\b(rape[ds]?|raping|gang-?raped?|sexual(?:ly)? (?:assault\w*|abuse\w*|harass\w*)|molest\w*|pocso)\b/i },
  { kind: 'child-victim', re: /\b(minor|child|children|girl|boy|toddler|infant|baby|newborn|stillborn|schoolgirl|schoolboy|student|juvenile)s?\b[^.]{0,40}\b(abus\w*|assault\w*|kidnap\w*|abduct\w*|murder\w*|killed|beaten|tortur\w*|trafficked|raped|molest\w*)\b|\bpocso\b/i },
  { kind: 'suicide', re: /\b(suicide|kills? (?:him|her|them)sel(?:f|ves)|ends? (?:his|her|their) life|self-harm)\b/i },
]

/** The kinds of care a story needs, from its headlines and summaries. */
export function careKinds(text: string): CareKind[] {
  return KINDS.filter((k) => k.re.test(text)).map((k) => k.kind)
}

const GROUP = String.raw`(?:hindus?|muslims?|sikhs?|christians?|jains?|buddhists?|dalits?|minorit(?:y|ies)|majority community|minority community)`
const HARM = String.raw`(?:attack\w*|lynch\w*|kill\w*|murder\w*|beat(?:en)?|thrash\w*|assault\w*|mob\w*|riot\w*|clash\w*|target\w*|torch\w*|vandalis\w*|vandaliz\w*|stone[- ]?pelt\w*)`
const INFLAMMATORY_RE = new RegExp(String.raw`\b${GROUP}\b[^.]{0,40}\b${HARM}\b|\b${HARM}\b[^.]{0,40}\b${GROUP}\b`, 'i')

/** The reports cast a religious group as attackers or victims: not alerted automatically. */
export function inflammatoryCommunal(text: string): boolean {
  return INFLAMMATORY_RE.test(text)
}

/** Why a story is still not alerted automatically, or null. */
export function blockReason(text: string): string | null {
  return inflammatoryCommunal(text) ? 'religious groups named as attackers or victims' : null
}

/** Capitalised words a sexual-violence or child-victim line may still use: big places and institutions, never a person or a locality. */
const SAFE_PROPER = new Set(
  [
    // States and union territories
    'andhra', 'pradesh', 'arunachal', 'assam', 'bihar', 'chhattisgarh', 'goa', 'gujarat', 'haryana', 'himachal', 'jharkhand', 'karnataka',
    'kerala', 'keralam', 'madhya', 'maharashtra', 'manipur', 'meghalaya', 'mizoram', 'nagaland', 'odisha', 'punjab', 'rajasthan', 'sikkim',
    'tamil', 'nadu', 'telangana', 'tripura', 'uttar', 'uttarakhand', 'west', 'bengal', 'jammu', 'kashmir', 'ladakh', 'delhi', 'chandigarh',
    'puducherry', 'lakshadweep', 'andaman', 'nicobar', 'islands', 'dadra', 'nagar', 'haveli', 'daman', 'diu', 'ncr', 'new',
    // Big cities
    'mumbai', 'kolkata', 'chennai', 'bengaluru', 'bangalore', 'hyderabad', 'pune', 'ahmedabad', 'jaipur', 'lucknow', 'patna', 'bhopal',
    'noida', 'ghaziabad', 'gurugram', 'gurgaon', 'faridabad', 'kanpur', 'surat', 'nagpur', 'indore', 'ranchi', 'raipur', 'guwahati',
    'srinagar', 'amritsar', 'ludhiana', 'kochi', 'varanasi', 'agra', 'visakhapatnam', 'thiruvananthapuram', 'bhubaneswar', 'dehradun', 'shimla',
    // Countries and regions
    'india', 'indian', 'pakistan', 'bangladesh', 'nepal', 'sri', 'lanka', 'china', 'us', 'usa', 'uk', 'united', 'states', 'kingdom',
    'america', 'american', 'britain', 'british', 'canada', 'australia', 'russia', 'ukraine', 'france', 'germany', 'italy', 'spain', 'japan',
    'israel', 'gaza', 'iran', 'iraq', 'syria', 'afghanistan', 'uae', 'dubai', 'saudi', 'arabia', 'europe', 'africa', 'asia',
    // Institutions and roles
    'police', 'court', 'high', 'supreme', 'district', 'sessions', 'special', 'fast-track', 'cbi', 'nia', 'ed', 'sit', 'pocso', 'act',
    'national', 'state', 'commission', 'women', 'child', 'children', 'rights', 'protection', 'government', 'ministry', 'union', 'centre',
    'chief', 'minister', 'governor', 'parliament', 'assembly', 'army', 'navy', 'railway', 'railways', 'hospital', 'aiims', 'un', 'unicef',
    // Days and months
    'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday', 'january', 'february', 'march', 'april', 'may', 'june',
    'july', 'august', 'september', 'october', 'november', 'december',
  ],
)

const RELIGION_GROUP_RE = new RegExp(String.raw`\b${GROUP}\b`, 'i')
const SUICIDE_METHOD_RE =
  /\b(hang\w*|hanged|noose|ceiling fan|poison\w*|pesticide|insecticide|overdose|sleeping pills|pills|jump(?:s|ed)? (?:off|from|in front)|self-immolat\w*|set (?:him|her|them)sel(?:f|ves) (?:on fire|ablaze)|slit|wrists?|drown\w*|gun(?:shot)?|shot (?:him|her)self|train tracks?|railway track)\b/i
const COMMITTED_SUICIDE_RE = /\bcommit(?:s|ted|ting)? suicide\b/i

/** Capitalised words of a line that are not its first word (names of people, places and bodies). */
function properWords(line: string): string[] {
  const words = line.replace(/[“”"‘’'`()[\]:;,.!?|]/g, ' ').split(/\s+/).filter(Boolean)
  return words.slice(1).filter((w) => /^[A-Z]/.test(w))
}

/** What the line breaks of the care its story needs; empty when it can be posted. */
export function careIssues(line: string, care: CareKind[] = []): string[] {
  const issues: string[] = []
  if (care.includes('sexual-violence') || care.includes('child-victim')) {
    const named = [...new Set(properWords(line).map((w) => w.replace(/-/g, ' ').split(' ')).flat().filter((w) => w && !SAFE_PROPER.has(w.toLowerCase())))]
    if (named.length)
      issues.push(
        `In a sexual-violence or child-victim story the law forbids anything that could identify the victim. Do not name anyone or any village, school, street or locality (${named.join(', ')}): use roles such as "a woman", "a minor", "the accused" or "police", and at most a big city, a state or a country.`,
      )
  }
  if (care.includes('suicide')) {
    if (SUICIDE_METHOD_RE.test(line)) issues.push('In a suicide story never say how the person died: leave the method out.')
    if (COMMITTED_SUICIDE_RE.test(line)) issues.push('Write "died by suicide", never "committed suicide".')
  }
  if (care.includes('communal') && RELIGION_GROUP_RE.test(line)) {
    issues.push('In a communal story do not name a religious or caste group: say what happened, where, and what police or the court did.')
  }
  return issues
}

/** Extra rules for the writer, one line per kind of care. */
export function carePrompt(care: CareKind[] = []): string[] {
  const out: string[] = []
  if (care.includes('sexual-violence') || care.includes('child-victim'))
    out.push(
      'This story involves sexual violence or a child as a victim. By law nothing may identify the victim: name nobody (not the victim, the family or the accused) and no village, school, street or locality. Use roles ("a woman", "a minor", "the accused", "police") and at most a big city, a state or a country. Do not describe the assault.',
    )
  if (care.includes('suicide'))
    out.push('This story involves a suicide. Never say how the person died. Write "died by suicide", never "committed suicide". No speculation about why.')
  if (care.includes('communal'))
    out.push('This story touches religion. Do not name any religious or caste group, do not say who attacked whom by religion: say what happened, where, and what police or the court did.')
  return out
}

/** Under every suicide alert: the government's free mental-health helpline. */
export const HELPLINE_LINE = 'Need support? Tele-MANAS helpline: 14416 (free, 24x7)'
/** The same line under a Hindi alert (the five-state election lane, xelection.ts). */
export const HELPLINE_LINE_HI = 'मदद चाहिए? Tele-MANAS हेल्पलाइन: 14416 (मुफ़्त, 24x7)'
