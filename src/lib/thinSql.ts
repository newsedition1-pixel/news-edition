import { sql } from 'drizzle-orm'
import { articles } from '@/lib/db/schema'
import { thinWordLimit } from '@/lib/thin'

/** Same count in SQL: tags and &nbsp; become spaces, then words are split on whitespace. */
export const articleWordsSql = sql<number>`coalesce(array_length(regexp_split_to_array(btrim(regexp_replace(regexp_replace(coalesce(${articles.content}, ''), '<[^>]+>|&nbsp;', ' ', 'g'), '\\s+', ' ', 'g')), ' '), 1), 0)`

/** WHERE condition for articles that are not thin (always true when the limit is 0). */
export function notThinSql(limit = thinWordLimit()) {
  return limit > 0 ? sql`${articleWordsSql} >= ${limit}` : sql`true`
}
