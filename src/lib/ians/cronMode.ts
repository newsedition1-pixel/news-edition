/**
 * Which IANS run the site's 15-minute timer starts (31 Dec 2026: GitHub's own schedule for ians-auto.yml dropped nearly every
 * run, so the site starts it, as it does the newsroom and the statement cards). Same plan as the old GitHub schedule, in UTC:
 *   :30 of hours 1-17 (7:00 AM to 11:00 PM IST)     clip      one statement Reel
 *   06:00 and 12:00 (11:30 AM and 5:30 PM IST)      pair      news package "आमने-सामने"
 *   16:00 (9:30 PM IST)                             roundup   news package "आज UP में क्या हुआ"
 *   16:45 (10:15 PM IST), catch-up 17:00             bulletin  the long 16:9 UP bulletin for YouTube (owner 31 Dec 2026,
 *                                                   monetization plan: watch hours come from long videos; ians/bulletin.mjs)
 *   22:45 (4:15 AM IST), catch-up 23:00              morning   the long morning UP bulletin (1 Jan 2027; off unless UP_MORNING=on;
 *                                                   ians/morning.mjs), so it is up when people wake
 *   02:00 and 08:45 (7:30 AM and 2:15 PM IST)       haryana   the Haryana news packages (owner 31 Dec 2026: "Daily 2 Haryana k
 *                                                   news package add krdo"; ians/haryana-package.mjs), catch-up 02:15 and 09:00.
 *                                                   Both are hours when Hindi Shorts viewers are most online, away from the
 *                                                   three packages above
 *   :00, :15, :45 of hours 2-17 (7:30 AM-11:15 PM)  breaking  fast lane (a light check; most runs find nothing)
 *   06:15, 12:15 and 16:15                          the package again, as a catch-up: it does nothing when the :00 run of that
 *                                                   package ended well (ians/package.mjs), and makes it when that run failed
 *                                                   (31 Dec 2026: the 11:30 AM package was lost to one failed connection)
 * The time is rounded to the nearest quarter hour, because the timer can fire a minute or two late. Pure and unit-tested.
 */
export type IansCronMode = 'clip' | 'pair' | 'roundup' | 'bulletin' | 'morning' | 'haryana' | 'breaking'

export function iansCronMode(now: Date): IansCronMode | null {
  const total = Math.round((now.getUTCHours() * 60 + now.getUTCMinutes() + now.getUTCSeconds() / 60) / 15) * 15
  const h = Math.floor(total / 60) % 24
  const m = total % 60
  if (m === 30) return h >= 1 && h <= 17 ? 'clip' : null
  if ((m === 0 || m === 15) && (h === 6 || h === 12)) return 'pair'
  if ((m === 0 || m === 15) && h === 16) return 'roundup'
  if ((m === 45 && h === 16) || (m === 0 && h === 17)) return 'bulletin'
  if ((m === 45 && h === 22) || (m === 0 && h === 23)) return 'morning'
  if (total === 2 * 60 || total === 2 * 60 + 15 || total === 8 * 60 + 45 || total === 9 * 60) return 'haryana'
  if (h >= 2 && h <= 17) return 'breaking'
  return null
}
