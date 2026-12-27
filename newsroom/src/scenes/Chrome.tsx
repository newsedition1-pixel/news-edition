/**
 * The on-air "chrome" that stays over every shot, laid out like an Indian TV news bulletin: the logo bug and the
 * AI disclosure at the top left, the date at the top right, and at the bottom a two-tier band (red story label and
 * the white headline of the current part) above the navy ticker. Also the red wipe that covers each cut.
 */
import React from 'react'
import { interpolate, spring, useCurrentFrame, useVideoConfig } from 'remotion'
import { C } from '../theme'

/** Heights of the bottom band, shared with the layouts above it. */
export const BAND = {
  long: { ticker: 64, head: 92, bottom: 0 },
  // Shorts keep the band clear of the platform's own buttons and caption area at the bottom.
  short: { ticker: 70, head: 150, bottom: 320 },
}
/**
 * The safe area of a Short or Reel. Phones taller than 9:16 fill the screen with the video and cut up to about
 * 110 px off each side, and the status bar and the app's own header cover the top, so text stays this far in.
 */
export const SAFE = { x: 110, top: 150 }
export const bandTop = (vertical: boolean) => {
  const b = vertical ? BAND.short : BAND.long
  return b.bottom + b.ticker + b.head
}

export const LogoBug: React.FC<{ vertical: boolean }> = ({ vertical }) => (
  <div style={{ position: 'absolute', top: vertical ? SAFE.top : 36, left: vertical ? SAFE.x : 48, display: 'flex', alignItems: 'stretch', boxShadow: '0 8px 28px rgba(0,0,0,.45)', borderRadius: 4, overflow: 'hidden' }}>
    <div style={{ background: `linear-gradient(180deg, ${C.red}, ${C.redDark})`, color: C.white, fontWeight: 800, fontSize: vertical ? 42 : 34, padding: vertical ? '10px 18px' : '8px 16px', letterSpacing: 1.5 }}>NEWS</div>
    <div style={{ background: C.white, color: C.navy, fontWeight: 800, fontSize: vertical ? 42 : 34, padding: vertical ? '10px 18px' : '8px 16px', letterSpacing: 1.5 }}>EDITION</div>
  </div>
)

export const DateLine: React.FC<{ text?: string; vertical: boolean }> = ({ text, vertical }) =>
  text ? (
    <div style={{ position: 'absolute', top: vertical ? SAFE.top + 8 : 42, right: vertical ? SAFE.x : 48, color: C.white, fontSize: vertical ? 30 : 26, fontWeight: 700, background: 'rgba(15,23,42,.78)', padding: '8px 16px', borderRadius: 4, borderBottom: `3px solid ${C.gold}` }}>
      {text}
    </div>
  ) : null

/** The disclosure that the presenter is AI-generated, shown whenever she is on screen. */
export const AiBadge: React.FC<{ text: string; vertical: boolean }> = ({ text, vertical }) => (
  <div style={{ position: 'absolute', top: vertical ? SAFE.top + 86 : 104, left: vertical ? SAFE.x : 48, background: 'rgba(255,255,255,.92)', color: C.navy, fontSize: vertical ? 26 : 20, fontWeight: 700, padding: '5px 12px', borderRadius: 4 }}>
    {text}
  </div>
)

/** The headline tier of the bottom band: the story label in red, the current part's headline in white. */
export const HeadlineBand: React.FC<{ label: string; text?: string; vertical: boolean }> = ({ label, text, vertical }) => {
  const frame = useCurrentFrame()
  const { fps } = useVideoConfig()
  const s = spring({ frame, fps, config: { damping: 200 }, durationInFrames: 14 })
  const b = vertical ? BAND.short : BAND.long
  return (
    <div style={{ position: 'absolute', left: 0, right: 0, bottom: b.bottom + b.ticker, height: b.head, display: 'flex', flexDirection: vertical ? 'column' : 'row', boxShadow: '0 -6px 24px rgba(0,0,0,.35)' }}>
      <div style={{ background: `linear-gradient(180deg, ${C.red}, ${C.redDark})`, color: C.white, fontWeight: 800, fontSize: vertical ? 30 : 34, padding: vertical ? `6px ${SAFE.x}px` : '0 30px', display: 'flex', alignItems: 'center', whiteSpace: 'nowrap', textTransform: 'uppercase', letterSpacing: 0.5, flexShrink: 0, minWidth: vertical ? undefined : 300, justifyContent: vertical ? 'flex-start' : 'center' }}>
        {label}
      </div>
      <div style={{ flex: 1, background: C.white, display: 'flex', alignItems: 'center', overflow: 'hidden', padding: vertical ? `0 ${SAFE.x}px` : '0 34px' }}>
        <div style={{ color: C.navy, fontWeight: 800, fontSize: vertical ? 40 : 46, lineHeight: 1.15, opacity: s, transform: `translateY(${(1 - s) * 30}px)`, whiteSpace: vertical ? 'normal' : 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
          {text}
        </div>
      </div>
    </div>
  )
}

export const Ticker: React.FC<{ items: string[]; vertical: boolean; label: string }> = ({ items, vertical, label }) => {
  const frame = useCurrentFrame()
  const line = items.join('   ●   ')
  const speed = vertical ? 4 : 3
  const width = Math.max(2000, line.length * (vertical ? 20 : 18))
  const x = -((frame * speed) % (width + 400))
  const b = vertical ? BAND.short : BAND.long
  return (
    <div style={{ position: 'absolute', left: 0, right: 0, bottom: b.bottom, height: b.ticker, display: 'flex', background: C.navy, borderTop: `3px solid ${C.gold}`, overflow: 'hidden' }}>
      <div style={{ background: C.gold, color: C.navy, fontWeight: 800, fontSize: vertical ? 30 : 26, padding: vertical ? `0 22px 0 ${SAFE.x}px` : '0 22px', display: 'flex', alignItems: 'center', zIndex: 2, whiteSpace: 'nowrap' }}>{label}</div>
      <div style={{ position: 'relative', flex: 1, overflow: 'hidden' }}>
        <div style={{ position: 'absolute', whiteSpace: 'nowrap', transform: `translateX(${x + 1900}px)`, color: C.white, fontSize: vertical ? 32 : 28, fontWeight: 600, lineHeight: `${b.ticker - 3}px` }}>{line}</div>
      </div>
    </div>
  )
}

/** A red and white diagonal wipe, 16 frames, that covers the cut between two parts (the cut is at frame 8). */
export const Wipe: React.FC = () => {
  const frame = useCurrentFrame()
  const x = interpolate(frame, [0, 16], [-300, 180], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' })
  return (
    <div style={{ position: 'absolute', inset: 0, overflow: 'hidden', pointerEvents: 'none' }}>
      <div style={{ position: 'absolute', top: '-20%', bottom: '-20%', left: `${x}%`, width: '220%', transform: 'skewX(-18deg)', display: 'flex' }}>
        <div style={{ flex: 1, background: C.red }} />
        <div style={{ width: '5%', background: C.white }} />
        <div style={{ width: '3%', background: C.navy }} />
      </div>
    </div>
  )
}

/**
 * The hook of a Short or Reel: a big headline that pops in on the first frame, over the picture and with the voice
 * already running, then gets out of the way. Placed in the upper middle, inside the safe area and above the band.
 */
export const HookOverlay: React.FC<{ text: string; frames: number }> = ({ text, frames }) => {
  const frame = useCurrentFrame()
  const { fps } = useVideoConfig()
  const pop = spring({ frame, fps, config: { damping: 12, stiffness: 180 }, durationInFrames: 10 })
  const out = interpolate(frame, [frames - 8, frames], [1, 0], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' })
  const size = text.length > 38 ? 70 : text.length > 26 ? 82 : 96
  return (
    <div style={{ position: 'absolute', left: SAFE.x - 20, right: SAFE.x - 20, top: 780, display: 'flex', justifyContent: 'center', opacity: out }}>
      <div style={{ transform: `scale(${0.6 + 0.4 * pop})`, opacity: Math.min(1, pop * 1.4), textAlign: 'center' }}>
        <span style={{ background: C.gold, color: C.navy, fontWeight: 800, fontSize: size, lineHeight: 1.22, padding: '8px 22px', boxDecorationBreak: 'clone', WebkitBoxDecorationBreak: 'clone', boxShadow: '0 14px 40px rgba(0,0,0,.55)' }}>{text}</span>
      </div>
    </div>
  )
}
