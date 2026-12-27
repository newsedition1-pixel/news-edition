import 'server-only'
import { put } from '@vercel/blob'
import { renderBreakingPoster, type PosterInput } from './breakingPoster'

/**
 * Draws a breaking poster and stores it in the Vercel Blob store, so X and Facebook can fetch it by URL. Never throws: null when the
 * poster could not be made or stored (the alert then goes out as text, as before). BREAKING_POSTERS=off switches posters off.
 */
export function postersOn(): boolean {
  return (process.env.BREAKING_POSTERS ?? '').trim().toLowerCase() !== 'off' && !!process.env.BLOB_READ_WRITE_TOKEN
}

export async function storeBreakingPoster(key: string, input: PosterInput): Promise<{ url: string } | { error: string }> {
  try {
    const png = await renderBreakingPoster(input)
    const day = new Date(input.at.getTime() + 330 * 60_000).toISOString().slice(0, 10)
    const name = `breaking/${day}/${key.replace(/[^A-Za-z0-9_-]/g, '-')}-${input.lang}.png`
    const blob = await put(name, png, { access: 'public', addRandomSuffix: true, contentType: 'image/png', cacheControlMaxAge: 30 * 24 * 3600 })
    return { url: blob.url }
  } catch (err) {
    return { error: (err instanceof Error ? err.message : String(err)).slice(0, 200) }
  }
}
