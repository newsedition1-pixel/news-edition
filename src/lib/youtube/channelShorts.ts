import 'server-only'
import { youtubeAccessToken } from '@/lib/newsroom/youtube'
import { iansShorts, type ChannelShort } from './channelShortsPure'

/** The channel's latest IANS statement Reels and packages for the Videos page, or [] when YouTube is not reachable. */
export async function latestIansShorts(max = 24): Promise<ChannelShort[]> {
  try {
    const t = await youtubeAccessToken()
    if (!t) return []
    const auth = { headers: { Authorization: `Bearer ${t.token}` }, signal: AbortSignal.timeout(10_000) }
    const ch = (await (await fetch('https://www.googleapis.com/youtube/v3/channels?part=contentDetails&mine=true', auth)).json()) as { items?: { contentDetails?: { relatedPlaylists?: { uploads?: string } } }[] }
    const uploads = ch.items?.[0]?.contentDetails?.relatedPlaylists?.uploads
    if (!uploads) return []
    const res = await fetch(`https://www.googleapis.com/youtube/v3/playlistItems?part=snippet&maxResults=50&playlistId=${encodeURIComponent(uploads)}`, auth)
    return res.ok ? iansShorts(await res.json(), max) : []
  } catch (e) {
    console.error('Videos page: YouTube list failed:', e instanceof Error ? e.message : e)
    return []
  }
}
