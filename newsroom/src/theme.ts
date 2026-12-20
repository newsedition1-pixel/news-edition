import { loadFont as loadDeva } from '@remotion/google-fonts/NotoSansDevanagari'
import { loadFont as loadInter } from '@remotion/google-fonts/Inter'

const deva = loadDeva('normal', { weights: ['400', '600', '700', '800'], subsets: ['devanagari', 'latin'] })
const inter = loadInter('normal', { weights: ['400', '600', '700', '800'], subsets: ['latin'] })

/** NewsEdition colours (same red and navy as the site and the daily Reel). */
export const C = {
  red: '#CC0001',
  redDark: '#8F0000',
  navy: '#0F172A',
  navy2: '#16213D',
  steel: '#1E2A4A',
  white: '#FFFFFF',
  grey: '#94A3B8',
  gold: '#F5B301',
  green: '#16A34A',
}

export const font = (lang: 'hi' | 'en') =>
  lang === 'hi' ? `${deva.fontFamily}, ${inter.fontFamily}, sans-serif` : `${inter.fontFamily}, ${deva.fontFamily}, sans-serif`
