/**
 * Haryana stories for a 3D package (owner 31 Dec 2026: 2 Haryana packages a day; 1 Jan 2027: "agr news package k liye visual nhi
 * mil rhe hai to 3D ka bhi use kr sakte ho", "political news package bhi rakhna hai"). When a Haryana slot has no story IANS
 * filmed, the 3D package tells one of the site's own published Haryana articles instead: already sourced and checked, no footage
 * needed. Politics may be told here (the normal 3D slots leave it out); deaths, violence, crime victims, children, faith and
 * caste still may not. Pure and unit-tested; packageRun.ts reads the database.
 */
import { htmlToText } from '../news/quality'
import { NEWSROOM_MAX_AGE_MS, usedRecently, type NewsroomLogEntry, type NewsroomRow } from './script'

const PLACE = /\b(haryana|gurugram|gurgaon|faridabad|rohtak|hisar|panipat|karnal|ambala|sonipat|sonepat|yamunanagar|kurukshetra|bhiwani|jind|sirsa|rewari|jhajjar|panchkula|kaithal|palwal|nuh|fatehabad|mahendragarh|charkhi dadri|manesar)\b/i
/** What no Haryana 3D package is about: harm to people, crime with victims, children, faith, caste. */
const HARM = /\b(dead|deaths?|dies|died|killed|kills|killings?|murder(?:ed|s)?|raped?|assault(?:ed)?|abuse[ds]?|suicide|bomb|blast|terror\w*|riots?|communal|hate|lynch\w*|crash(?:ed)?|gang|shootout|shot|firing|victims?|injured|hostages?|minors?|child|children|student|religion|religious|temple|mosque|church|caste|body found|kidnap\w*|accident|burn(?:t|ed) alive|drown\w*|stampede)\b/i
/** Real-estate launches, concerts and company notices: nobody in Haryana stops scrolling for these. */
const DULL = /\b(sells? out|sold out|crore project|luxury|residences|launch(?:es|ed)? (?:project|store|showroom)|invites? (?:partners|bids|tenders)|joint venture|concert|gig|festival line-?up|senior living)\b/i
const POLITICS = /\b(governor|chief minister|minister|assembly|bill|vote|bjp|congress|inld|jjp|aap|saini|hooda|surjewala|selja|khattar|vij|chautala|opposition|mla|mlas|mp|election|polls?|cabinet|party)\b/i
const DAILY = /\b(jobs?|recruitment|exam|hssc|hpsc|scheme|pension|farmers?|crop|msp|sugarcane|toll|traffic|metro|road|power|electricity|water|school|weather|rain|fog|hail|advisory|health|dengue|virus|price|refund|property tax)\b/i
const SPORT = /\b(wrestl\w+|vinesh|phogat|neeraj chopra|manu bhaker|medal|boxing|kabaddi|trials?|champion\w*)\b/i

/** A Haryana slot gets one 3D package: a second run within three hours of the last one (a late catch-up) makes nothing. */
const SLOT_MS = 3 * 3_600_000
export const deskSlotTaken = (log: NewsroomLogEntry[], now: Date) => log.some((e) => e.desk === 'haryana' && now.getTime() - Date.parse(e.at) < SLOT_MS)

const words = (s: string) => s.split(/\s+/).filter(Boolean).length

export function isHaryanaRow(row: Pick<NewsroomRow, 'title' | 'excerpt' | 'categorySlug'>): boolean {
  return PLACE.test(row.title) || (row.categorySlug === 'haryana-news' && PLACE.test(`${row.title} ${row.excerpt ?? ''}`))
}

export const isHaryanaPolitics = (row: Pick<NewsroomRow, 'title'>) => POLITICS.test(row.title)

/** The best Haryana articles for a 3D package: fresh, enough in them, tellable, not used lately; politics first when asked. */
export function pickHaryanaRows(rows: NewsroomRow[], log: NewsroomLogEntry[], now: Date, limit = 3, politicsFirst = false): NewsroomRow[] {
  const score = (r: NewsroomRow) => {
    const ageH = (now.getTime() - r.publishedAt!.getTime()) / 3_600_000
    return (POLITICS.test(r.title) ? 35 : 0) + (DAILY.test(r.title) ? 30 : 0) + (SPORT.test(r.title) ? 25 : 0) + (r.isBreaking ? 15 : 0) - ageH
  }
  return rows
    .filter((r) => r.publishedAt && now.getTime() - r.publishedAt.getTime() <= NEWSROOM_MAX_AGE_MS && r.publishedAt.getTime() <= now.getTime())
    .filter((r) => isHaryanaRow(r) && !HARM.test(`${r.title} ${r.excerpt ?? ''}`) && !DULL.test(r.title))
    .filter((r) => !usedRecently(log, r.id, now) && words(htmlToText(r.content)) >= 200)
    .sort((a, b) => (politicsFirst ? Number(isHaryanaPolitics(b)) - Number(isHaryanaPolitics(a)) : 0) || score(b) - score(a))
    .slice(0, limit)
}

/** Extra rules for the script of a Haryana story, added to the normal package prompt. */
export function haryanaRules(row: Pick<NewsroomRow, 'title'>): string {
  return [
    'HARYANA DESK: the viewer lives in Haryana. "region" is "Haryana". Say early what this means for the state.',
    isHaryanaPolitics(row)
      ? 'This is POLITICAL news. Give every claim, charge and promise to the leader or party that made it, never as fact, in the title, hook and ticker too. If the story has two sides, give both the same room. Never say or hint why something happened when the story gives no reason: say that no reason was given. No praise, no mockery, no prediction. The poll asks for the viewer\'s view, never whom to vote for.'
      : '',
    isHaryanaPolitics(row) ? 'For a story about the state government, a post in it or its parties, one of the "places" is {"name": "विधानसभा परिसर, चंडीगढ़", "name_en": "Palace of Assembly Chandigarh"}.' : '',
    'If someone is accused, arrested or under investigation: do not name them, say what the police or the agency says, never that they are guilty.',
  ].filter(Boolean).join('\n')
}

/** Is this article the same event as something already told in a package? The article is English, the packages Hindi, so a model reads them. */
export function toldPrompt(row: Pick<NewsroomRow, 'title' | 'excerpt'>, told: string[]): { system: string; user: string } {
  return {
    system: 'You compare news stories. Answer true only when the new story is about the same event as one of the earlier ones (a later turn of the same matter with real news in it is not the same). Answer JSON only: {"same": true} or {"same": false}.',
    user: `New story: ${row.title}. ${row.excerpt ?? ''}\n\nEarlier stories:\n${told.map((t) => `- ${t}`).join('\n')}`,
  }
}
