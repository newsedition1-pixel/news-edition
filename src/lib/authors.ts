/**
 * Author display helpers (pure, no server-only import, unit-tested in authors.test.ts).
 *
 * Why (AdSense / E-E-A-T review, Dec 2026): older articles were published under an account named "Admin", and most
 * author accounts have no bio, so the author box and the author page said nothing about who stands behind a story.
 */

/** Account names that describe a login, not a person. Shown as the staff byline until the articles are moved. */
const GENERIC_ACCOUNT_RX = /^(admin|administrator|super ?admin|site ?admin|web ?master|webmaster|root|test|user)$/i

export const STAFF_BYLINE = 'NewsEdition Staff'

// Bylines that name the newsroom, not a person: "News Edition Desk" (about a third of the 50 newest stories on
// 20 Dec 2026), the staff byline, an old "News Edition Web" account. "NewsEdition"/"News Edition" in an account name,
// or a desk word, means the account is the newsroom.
const DESK_BYLINE_RX = /\bnews ?edition|\b(desk|staff|bureau|newsroom)\b/i

/**
 * True when a byline is the newsroom (a desk) rather than a person. Structured data then describes it as an
 * Organization that is part of NewsEdition: calling a desk a Person is a false statement to search engines.
 */
export function isDeskByline(name: string | null | undefined): boolean {
  const n = String(name ?? '').trim()
  if (!n) return false
  return isGenericAccountName(n) || DESK_BYLINE_RX.test(n)
}

export function isGenericAccountName(name: string | null | undefined): boolean {
  return GENERIC_ACCOUNT_RX.test(String(name ?? '').trim())
}

/** "India", "India and Business", "India, Business and World". */
export function listNames(names: string[]): string {
  const n = names.filter(Boolean)
  if (n.length <= 1) return n[0] ?? ''
  return `${n.slice(0, -1).join(', ')} and ${n[n.length - 1]}`
}

/**
 * A factual one-paragraph profile for an author who has not written a bio: role, number of published articles and
 * the sections they publish most in. Built only from the database, so it never claims experience nobody checked.
 */
export function fallbackAuthorBio(opts: {
  name: string
  roleLabel: string
  total: number
  topCategories: string[]
}): string {
  const { name, roleLabel, total, topCategories } = opts
  const sections = listNames(topCategories.slice(0, 3))
  const count = `${total.toLocaleString('en-IN')} published ${total === 1 ? 'article' : 'articles'}`
  const tail = total > 0 ? `${count}${sections ? `, mostly on ${sections}` : ''}` : ''
  if (name === STAFF_BYLINE) {
    return `${STAFF_BYLINE} is the byline for stories prepared by the NewsEdition newsroom${tail ? ` (${tail})` : ''}.`
  }
  const role = roleLabel === 'Editor-in-Chief'
    ? 'the Editor-in-Chief of NewsEdition'
    : `${/^[aeiou]/i.test(roleLabel) ? 'an' : 'a'} ${roleLabel} at NewsEdition`
  return tail ? `${name} is ${role} and has ${tail}.` : `${name} is ${role}.`
}

// Beats a desk bio can name, and the words in a section name that belong to the same beat.
const BEATS: { bio: RegExp; section: RegExp }[] = [
  { bio: /\b(business|markets?|econom(?:y|ic|ics)|financ(?:e|ial)|corporate|stocks?|companies|banking)\b/i, section: /\b(business|market|econom|financ|money|corporate|stock|bank)/i },
  { bio: /\b(sports?|cricket|football|hockey|athletes?)\b/i, section: /\b(sport|cricket|football)/i },
  { bio: /\b(entertainment|films?|movies?|bollywood|cinema|celebrit(?:y|ies)|television|ott)\b/i, section: /\b(entertainment|film|movie|bollywood|cinema|celebrit|tv|ott)/i },
  { bio: /\b(technology|tech|gadgets?|startups?|science)\b/i, section: /\b(tech|gadget|science|startup)/i },
  { bio: /\b(world|international|global affairs|foreign affairs|geopolitic\w*)\b/i, section: /\b(world|international|global|foreign)/i },
  { bio: /\b(health|medicine|medical|wellness)\b/i, section: /\b(health|medic|wellness|lifestyle)/i },
]

/**
 * The author bio shown under an article. Two problems the AdSense review found (24 Dec 2026): a desk's bio about
 * one beat ("covers business and markets") under a world or politics story, and bios cut off in the middle of a
 * sentence. A bio that names only beats other than the article's section is not shown (the role line stays), and a
 * long bio is shortened to whole sentences.
 */
export function bioForArticle(bio: string | null | undefined, sectionName: string | null | undefined, max = 320): string | null {
  const text = String(bio ?? '').replace(/\s+/g, ' ').trim()
  if (!text) return null
  const section = String(sectionName ?? '')
  const named = BEATS.filter((b) => b.bio.test(text))
  if (named.length > 0 && section && !named.some((b) => b.section.test(section))) return null
  if (text.length <= max) return text
  const sentences = text.match(/[^.!?]+[.!?]+(?=\s|$)/g) ?? []
  let out = ''
  for (const s of sentences) {
    const next = `${out} ${s.trim()}`.trim()
    if (next.length > max) break
    out = next
  }
  if (out) return out
  // One very long sentence: cut at a word and say so.
  const cut = text.slice(0, max - 1)
  const at = cut.lastIndexOf(' ')
  return `${cut.slice(0, at > max * 0.6 ? at : max - 1).replace(/[,:;\- ]+$/, '')}…`
}
