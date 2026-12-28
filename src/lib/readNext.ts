/**
 * "Read next" picks for the end of an article (25 Dec 2026, website growth task). Readers opened about 1.4 pages per
 * visit (Vercel request data, 11-24 Dec 2026), and the only related stories sat in the sidebar, which phones do not
 * show. This picks the stories most likely to interest someone who just finished this one: shared tags first, then
 * the same category, newest first, no repeats of the same headline. Pure, unit-tested.
 */
export interface ReadNextCandidate {
  id: number
  slug: string
  title: string
  tags: string[] | null
  categoryId: number | null
  publishedAt: Date | null
}

const norm = (s: string) => s.trim().toLowerCase()
// Tags every story carries say nothing about the topic.
const GENERIC = new Set(['news', 'india', 'latest news', 'breaking news', 'world', 'top news', 'newsedition'])

// Words of a headline that say nothing about its subject.
const TITLE_STOP = new Set(['says', 'said', 'after', 'over', 'with', 'from', 'into', 'amid', 'their', 'this', 'that', 'will', 'than', 'what', 'when', 'about', 'more', 'year', 'years', 'first', 'calls', 'claims', 'india', 'indian', 'news', 'top', 'gets', 'sets', 'make', 'makes', 'back', 'also', 'still', 'could', 'would', 'some', 'week', 'days', 'today'])

/** Subject words of a headline: four letters or more, lower case, light plural ending removed. */
function titleWords(title: string): Set<string> {
  return new Set(
    (title.toLowerCase().match(/[a-z]{4,}/g) ?? [])
      .filter((w) => !TITLE_STOP.has(w))
      .map((w) => w.replace(/(?:es|s)$/, '')),
  )
}

function topicTags(tags: string[] | null | undefined): Set<string> {
  return new Set((tags ?? []).map(norm).filter((t) => t && !GENERIC.has(t)))
}

/**
 * `fill` (newest stories of any section, 27 Dec 2026; since 28 Dec only those sharing a headline subject word) tops the list up when the topic and category picks are fewer
 * than `limit`: a story in a thin section with no shared tags (the first Maharashtra story, Pune, live 27 Dec 2026) had
 * no Read next block at all, so the page linked to no other story. Ids in `exclude` (the sidebar's stories) are not
 * used for the fill.
 */
export function pickReadNext<T extends ReadNextCandidate>(
  current: { slug: string; title: string; tags: string[] | null; categoryId: number | null },
  candidates: T[],
  limit = 4,
  fill: T[] = [],
  exclude: Iterable<number> = [],
): T[] {
  const mine = topicTags(current.tags)
  const seenTitles = new Set([norm(current.title)])
  const scored = candidates
    .filter((c) => c.slug !== current.slug)
    .map((c) => {
      let shared = 0
      for (const t of topicTags(c.tags)) if (mine.has(t)) shared++
      const sameCategory = current.categoryId != null && c.categoryId === current.categoryId
      return { c, score: shared * 10 + (sameCategory ? 3 : 0), when: c.publishedAt?.getTime() ?? 0 }
    })
    .sort((a, b) => b.score - a.score || b.when - a.when)
  const out: T[] = []
  for (const { c } of scored) {
    const t = norm(c.title)
    if (seenTitles.has(t)) continue
    seenTitles.add(t)
    out.push(c)
    if (out.length >= limit) break
  }
  if (out.length >= limit || fill.length === 0) return out
  const skip = new Set<number>([...exclude, ...out.map((c) => c.id)])
  // 28 Dec 2026 (owner "Haan, theek karo" to the night watch): the fill had put UP politics and Lucknow stories under a Pune pub
  // firing article. A fill story must share a word of the headline's subject ("arrested", "police", "firing"); with none, the
  // list stays shorter.
  const words = titleWords(current.title)
  const newest = fill
    .filter((c) => c.slug !== current.slug && !skip.has(c.id) && [...titleWords(c.title)].some((w) => words.has(w)))
    .sort((a, b) => (b.publishedAt?.getTime() ?? 0) - (a.publishedAt?.getTime() ?? 0))
  for (const c of newest) {
    const t = norm(c.title)
    if (seenTitles.has(t)) continue
    seenTitles.add(t)
    skip.add(c.id)
    out.push(c)
    if (out.length >= limit) break
  }
  return out
}
