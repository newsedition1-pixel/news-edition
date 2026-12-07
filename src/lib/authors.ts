/**
 * Author display helpers (pure, no server-only import, unit-tested in authors.test.ts).
 *
 * Why (AdSense / E-E-A-T review, Dec 2026): older articles were published under an account named "Admin", and most
 * author accounts have no bio, so the author box and the author page said nothing about who stands behind a story.
 */

/** Account names that describe a login, not a person. Shown as the staff byline until the articles are moved. */
const GENERIC_ACCOUNT_RX = /^(admin|administrator|super ?admin|site ?admin|web ?master|webmaster|root|test|user)$/i

export const STAFF_BYLINE = 'NewsEdition Staff'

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
