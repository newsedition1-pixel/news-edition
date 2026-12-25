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

function topicTags(tags: string[] | null | undefined): Set<string> {
  return new Set((tags ?? []).map(norm).filter((t) => t && !GENERIC.has(t)))
}

export function pickReadNext<T extends ReadNextCandidate>(
  current: { slug: string; title: string; tags: string[] | null; categoryId: number | null },
  candidates: T[],
  limit = 4,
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
  return out
}
