/**
 * The statement Short with a Hindi narrator (owner 31 Dec 2026, YouTube monetization plan, "Taiyaar karo"). A 6-second card
 * with only text and music reads to YouTube as template content, which it does not pay for. For the YouTube copy only, the
 * narrator (ElevenLabs, the IANS packages' voice) reads "<name> का बयान।" and the leader's exact words, and the card stays on
 * screen until she has finished (its last frame held), the music low under her. Instagram, Facebook and X keep the card as it
 * was. With a voice the upload is declared "altered or synthetic" (AI voice). Any failure returns null: the plain card goes up,
 * as before. QUOTE_CARDS_YT_VOICE=off turns it off. About 120 narrator characters a card.
 */
import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { speak } from '../ians/anchor.mjs'

const CARD_S = 6
const MAX_VOICE_S = 40

/** The narrator's words for a card: who said it, then the exact words. */
export function voiceText(card) {
  const name = String(card?.name ?? '').replace(/\s+/g, ' ').trim()
  const quote = String(card?.quote ?? '').replace(/\s+/g, ' ').replace(/^["“]|["”]$/g, '').trim()
  if (!name || !quote) return ''
  return `${name} का बयान। ${quote}`
}

export function voiceOn(env = process.env) {
  return (env.QUOTE_CARDS_YT_VOICE ?? '').trim() !== 'off' && !!env.ELEVENLABS_API_KEY
}

const secs = (f) => Number(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', f]).toString().trim())

/** Returns the path of the narrated Short, or null (then the plain card goes to YouTube). */
export async function voicedShort(reel, card, key, log = console.log) {
  if (!voiceOn() || !reel || !existsSync(reel)) return null
  const text = voiceText(card)
  if (!text) return null
  try {
    const mp3 = `out/${key}-voice.mp3`
    const vlen = await speak(text, mp3)
    if (!(vlen > 0) || vlen > MAX_VOICE_S) { log(`narrator left out (${vlen.toFixed?.(1) ?? vlen} s)`); return null }
    const total = Math.max(CARD_S, vlen + 1.3)
    const hold = Math.max(0, total - secs(reel))
    const out = `out/${key}-reel-voice.mp4`
    execFileSync('ffmpeg', ['-y', '-v', 'error', '-i', reel, '-i', mp3, '-filter_complex',
      `[0:v]tpad=stop_mode=clone:stop_duration=${hold.toFixed(2)}[v];` +
      `[0:a]volume=0.3,apad[m];[1:a]aresample=44100,aformat=channel_layouts=stereo,adelay=300|300,volume=1.5[n];` +
      `[m][n]amix=inputs=2:duration=longest:normalize=0,atrim=0:${total.toFixed(2)}[a]`,
      '-map', '[v]', '-map', '[a]', '-t', total.toFixed(2), '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-pix_fmt', 'yuv420p',
      '-c:a', 'aac', '-b:a', '128k', '-ar', '44100', '-movflags', '+faststart', out], { stdio: 'inherit' })
    log(`narrated Short: ${total.toFixed(1)} s`)
    return out
  } catch (e) {
    log(`narrator not added (${String(e?.message ?? e).slice(0, 120)})`)
    return null
  }
}
