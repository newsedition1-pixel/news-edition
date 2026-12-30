/**
 * The site's Videos page (30 Dec 2026 growth plan, owner "haan krdo"): the channel's latest statement Reels and news packages
 * made from IANS clips, which carry a "Ref: …" or "Pkg: …" line in their YouTube description. Pure, unit-tested.
 */
export interface ChannelShort {
  id: string
  title: string
  publishedAt: string
  thumb: string
}

const MARK = /(^|\n)(Ref: [0-9a-f]{10}|Pkg: \d{4}-\d{2}-\d{2}-[a-z]+-\d{1,2})($|\n)/
const ID = /^[A-Za-z0-9_-]{11}$/

/** Shorts from a playlistItems answer that carry the IANS clip mark, newest first, titles without hashtags. */
export function iansShorts(raw: unknown, max = 24): ChannelShort[] {
  const items = Array.isArray((raw as { items?: unknown })?.items) ? (raw as { items: unknown[] }).items : []
  const out: ChannelShort[] = []
  for (const it of items) {
    const sn = (it as { snippet?: Record<string, unknown> }).snippet ?? {}
    const id = String((sn.resourceId as { videoId?: unknown } | undefined)?.videoId ?? '')
    const desc = typeof sn.description === 'string' ? sn.description : ''
    const title = typeof sn.title === 'string' ? sn.title.replace(/#\S+/g, '').replace(/\s+/g, ' ').trim() : ''
    const publishedAt = typeof sn.publishedAt === 'string' ? sn.publishedAt : ''
    if (!ID.test(id) || !title || !MARK.test(desc) || /private video|deleted video/i.test(title)) continue
    out.push({ id, title: title.slice(0, 140), publishedAt, thumb: `https://i.ytimg.com/vi/${id}/hqdefault.jpg` })
  }
  return out.sort((a, b) => Date.parse(b.publishedAt) - Date.parse(a.publishedAt)).slice(0, max)
}
