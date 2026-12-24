/**
 * The State menu's sections (owner 24 Dec 2026): Haryana and Uttar Pradesh lose the word "News" from their names, and Delhi,
 * Maharashtra, Karnataka, Tamil Nadu and Kerala are added next to them, built like Haryana (a category under State).
 *
 * Pure planning, unit-tested; scheduler.ts `ensureStateSections` applies the plan to the database on each run. Addresses never
 * change (the slugs stay, so /haryana-news and /uttar-pradesh-news keep working and keep their search ranking). A name is only
 * changed while it is still the old one, and a section is only created while no category has its slug, so an admin can rename,
 * move or switch off a section afterwards in Admin > Categories and it is left alone.
 */
import { NEW_STATE_SECTIONS, STATE_SECTION_RENAMES, UP_SLUG } from './desks'
import { UP_CATEGORY_DESCRIPTION, UP_CATEGORY_NAME } from './upDesk'

export interface SectionRow {
  id: number
  slug: string
  name: string
  parentId: number | null
  color: string | null
  sortOrder: number
}

export interface SectionToCreate {
  slug: string
  name: string
  description: string
  parentId: number | null
  color: string | null
  sortOrder: number
}

export interface SectionPlan {
  renames: { id: number; slug: string; to: string }[]
  creates: SectionToCreate[]
}

/** Every slug the plan looks at. */
export const STATE_SECTION_SLUGS: string[] = ['haryana-news', UP_SLUG, ...NEW_STATE_SECTIONS.map((s) => s.slug)]

/** In menu order after Haryana: Uttar Pradesh, then the five sections of 24 Dec 2026. */
const TO_CREATE: { slug: string; name: string; description: string }[] = [
  { slug: UP_SLUG, name: UP_CATEGORY_NAME, description: UP_CATEGORY_DESCRIPTION },
  ...NEW_STATE_SECTIONS,
]

/**
 * What to change. New sections go under Haryana's parent (State), with Haryana's colour, ordered right after Haryana. Without
 * Haryana there is no State parent to copy, so nothing is created (the renames still apply).
 */
export function planStateSections(rows: SectionRow[]): SectionPlan {
  const bySlug = new Map(rows.map((r) => [r.slug, r]))
  const renames = STATE_SECTION_RENAMES.flatMap((r) => {
    const row = bySlug.get(r.slug)
    return row && row.name.trim() === r.from ? [{ id: row.id, slug: r.slug, to: r.to }] : []
  })
  const haryana = bySlug.get('haryana-news')
  if (!haryana) return { renames, creates: [] }
  const creates: SectionToCreate[] = []
  TO_CREATE.forEach((s, i) => {
    if (bySlug.has(s.slug)) return
    creates.push({ ...s, parentId: haryana.parentId, color: haryana.color, sortOrder: haryana.sortOrder + 1 + i })
  })
  return { renames, creates }
}
