/**
 * Leaders' statement cards for NewsEdition's social handles (owner 22 Dec 2026: "is tarah k poster ... logo News Edition ka hona
 * chahiye", "sabhi photo original honi chahiye").
 *
 *   QuotePoster   1080x1350 still for the Instagram and Facebook feed
 *   QuoteReel     1080x1920, 6 seconds, for Reels and YouTube Shorts (same card, animated, inside the phone safe area)
 *
 * The quote is printed exactly as the speaker's words were reported (the picker checks that), with the speaker's name in gold and
 * their post below. The photo is a real photograph from a licensed, reuse-allowed source (or none): it is only cropped and faded
 * into the dark background, never redrawn or generated. The NewsEdition logo and site address are the only branding.
 */
import React from 'react'
import { AbsoluteFill, Img, interpolate, spring, staticFile, useCurrentFrame, useVideoConfig } from 'remotion'
import { C, font } from './theme'

export type QuoteProps = {
  lang: 'hi' | 'en'
  /** The statement, word for word. */
  quote: string
  /** Speaker's name as readers know it. */
  name: string
  /** Their post or party role, short. */
  role: string
  /** Real photo of the speaker (path under public/ or https URL); the card works without one. */
  photo?: string
  /** Date line, e.g. "22 दिसंबर 2026". */
  date?: string
}

export const QUOTE_FPS = 30
export const QUOTE_REEL_SECONDS = 6

const src = (p: string) => (/^https?:|^data:/.test(p) ? p : staticFile(p))
const BG = `radial-gradient(ellipse at 80% 70%, #1b2747 0%, #0b1120 48%, #04070f 100%)`

/** Quote type size by length, so long statements still fit in the text column. */
function quoteSize(text: string, vertical: boolean, withPhoto: boolean) {
  const n = [...text].length
  const big = vertical ? 92 : 88
  if (n <= 40) return big
  if (n <= 70) return big - 10
  if (n <= 100) return big - 20
  if (n <= 140) return big - 28
  return withPhoto ? big - 36 : big - 32
}

const Logo: React.FC<{ scale?: number }> = ({ scale = 1 }) => (
  <div style={{ display: 'flex', borderRadius: 4, overflow: 'hidden', boxShadow: '0 8px 28px rgba(0,0,0,.5)' }}>
    <div style={{ background: `linear-gradient(180deg, ${C.red}, ${C.redDark})`, color: C.white, fontWeight: 800, fontSize: 38 * scale, padding: `${9 * scale}px ${17 * scale}px`, letterSpacing: 1.5, fontFamily: 'Inter, sans-serif' }}>NEWS</div>
    <div style={{ background: C.white, color: C.navy, fontWeight: 800, fontSize: 38 * scale, padding: `${9 * scale}px ${17 * scale}px`, letterSpacing: 1.5, fontFamily: 'Inter, sans-serif' }}>EDITION</div>
  </div>
)

/** The card; `t` is the animation clock in frames (a still passes a frame long after every entrance has finished). */
const Card: React.FC<QuoteProps & { vertical: boolean; t: number; fps: number }> = ({ lang, quote, name, role, photo, date, vertical, t, fps }) => {
  const W = 1080
  const H = vertical ? 1920 : 1350
  // Phones cut the sides of a Reel and cover its top and bottom with the app's own buttons.
  const padX = vertical ? 110 : 72
  const top = vertical ? 170 : 64
  const bottomBar = vertical ? 330 : 0
  const ease = (from: number, dur = 0.5) => spring({ frame: t - from * fps, fps, durationInFrames: Math.round(dur * fps), config: { damping: 200 } })

  const photoIn = ease(0, 0.8)
  const zoom = interpolate(t, [0, QUOTE_REEL_SECONDS * fps], [1.06, 1], { extrapolateRight: 'clamp' })
  const words = quote.split(/\s+/).filter(Boolean)
  const perWord = Math.min(0.12, 2.0 / Math.max(words.length, 1))
  const nameIn = ease(0.5 + words.length * perWord + 0.15, 0.5)
  const footIn = ease(0.2, 0.6)
  // Without a photo the statement gets the room: bigger type, set lower so it sits in the middle of the card.
  const size = quoteSize(quote, vertical, !!photo) + (photo ? 0 : 8)
  const quoteTop = top + (vertical ? 120 : 108) + (photo ? 0 : vertical ? 180 : 120)

  // The photo takes the lower right; the name sits to its left, as on a printed quote card.
  // On a Reel the photo runs to the bottom edge (the app's caption covers that strip anyway), so no empty band is left.
  const photoW = vertical ? 800 : 640
  const photoH = vertical ? 1340 : 780

  return (
    <AbsoluteFill style={{ fontFamily: font(lang), background: BG, overflow: 'hidden' }}>
      {photo && (
        <div style={{ position: 'absolute', right: 0, bottom: 0, width: photoW, height: photoH, opacity: photoIn, overflow: 'hidden',
          WebkitMaskImage: 'linear-gradient(90deg, transparent 0%, #000 34%), linear-gradient(180deg, transparent 0%, #000 26%)',
          WebkitMaskComposite: 'source-in', maskImage: 'linear-gradient(90deg, transparent 0%, #000 34%), linear-gradient(180deg, transparent 0%, #000 26%)', maskComposite: 'intersect' }}>
          <Img src={src(photo)} style={{ width: '100%', height: '100%', objectFit: 'cover', objectPosition: vertical ? '50% 12%' : '50% 18%', transform: `scale(${zoom})`, transformOrigin: '60% 30%' }} />
        </div>
      )}
      {/* Thin red rule down the left edge: NewsEdition's red, nothing borrowed from anyone else's card. */}
      <div style={{ position: 'absolute', left: 0, top: 0, bottom: 0, width: 14, background: `linear-gradient(180deg, ${C.red}, ${C.redDark})` }} />

      <div style={{ position: 'absolute', top, left: padX, right: padX, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <Logo scale={vertical ? 1.05 : 0.95} />
        {date && <div style={{ color: C.grey, fontSize: vertical ? 30 : 28, fontWeight: 600 }}>{date}</div>}
      </div>

      <div style={{ position: 'absolute', top: quoteTop, left: padX, right: padX }}>
        <div style={{ color: C.red, fontFamily: 'Georgia, serif', fontWeight: 700, fontSize: vertical ? 210 : 190, lineHeight: 0.8, height: vertical ? 120 : 110, opacity: ease(0, 0.4) }}>“</div>
        <div style={{ color: C.white, fontWeight: 800, fontSize: size, lineHeight: 1.28, textShadow: '0 4px 22px rgba(0,0,0,.65)', maxWidth: photo ? (vertical ? 860 : 900) : undefined }}>
          {words.map((w, i) => {
            const s = ease(0.4 + i * perWord, 0.35)
            return (
              <span key={i} style={{ display: 'inline-block', marginRight: '0.26em', opacity: s, transform: `translateY(${(1 - s) * 24}px)` }}>{w}</span>
            )
          })}
        </div>
      </div>

      <div style={{ position: 'absolute', left: padX, bottom: bottomBar + (vertical ? 150 : 110), width: photo ? (vertical ? 470 : 520) : W - 2 * padX, opacity: nameIn, transform: `translateX(${(1 - nameIn) * -30}px)` }}>
        <div style={{ width: 90, height: 8, background: C.gold, marginBottom: 22, borderRadius: 2 }} />
        <div style={{ color: C.gold, fontWeight: 800, fontSize: vertical ? 64 : 60, lineHeight: 1.15 }}>{name}</div>
        {role && <div style={{ color: '#E2E8F0', fontWeight: 600, fontSize: vertical ? 36 : 34, marginTop: 10, lineHeight: 1.25 }}>{role}</div>}
      </div>

      {/* Site address: on the poster a slim band at the bottom; on the Reel above the area the app's buttons cover. */}
      <div style={{ position: 'absolute', left: 0, right: 0, bottom: vertical ? bottomBar + 26 : 0, height: vertical ? 64 : 58, background: vertical ? 'transparent' : 'rgba(4,7,15,.82)', display: 'flex', alignItems: 'center', justifyContent: vertical ? 'center' : 'flex-start', paddingLeft: vertical ? 0 : padX, opacity: footIn }}>
        <div style={{ color: C.white, fontSize: vertical ? 32 : 28, fontWeight: 700, letterSpacing: 0.5, fontFamily: 'Inter, sans-serif', background: vertical ? 'rgba(4,7,15,.72)' : 'transparent', padding: vertical ? '8px 22px' : 0, borderRadius: 32 }}>
          <span style={{ color: C.red }}>●</span> newsedition.in
        </div>
      </div>
    </AbsoluteFill>
  )
}

/** Still for the feed: drawn as the Reel's final frame, so every element is in place. */
export const QuotePoster: React.FC<QuoteProps> = (p) => {
  const { fps } = useVideoConfig()
  return <Card {...p} vertical={false} t={QUOTE_REEL_SECONDS * fps} fps={fps} />
}

export const QuoteReel: React.FC<QuoteProps> = (p) => {
  const frame = useCurrentFrame()
  const { fps } = useVideoConfig()
  return <Card {...p} vertical t={frame} fps={fps} />
}
