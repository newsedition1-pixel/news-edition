/**
 * The on-air "chrome" that stays over every shot: logo bug, topic strap, lower third, ticker and the AI badge.
 */
import React from 'react'
import { interpolate, spring, useCurrentFrame, useVideoConfig } from 'remotion'
import { C } from '../theme'

export const LogoBug: React.FC<{ vertical: boolean }> = ({ vertical }) => (
  <div style={{ position: 'absolute', top: vertical ? 70 : 40, left: vertical ? 50 : 56, display: 'flex', alignItems: 'center', gap: 0, boxShadow: '0 6px 24px rgba(0,0,0,.35)' }}>
    <div style={{ background: C.red, color: C.white, fontWeight: 800, fontSize: vertical ? 40 : 34, padding: '10px 18px', letterSpacing: 1 }}>NEWS</div>
    <div style={{ background: C.white, color: C.navy, fontWeight: 800, fontSize: vertical ? 40 : 34, padding: '10px 18px', letterSpacing: 1 }}>EDITION</div>
  </div>
)

export const TopicStrap: React.FC<{ topic: string; vertical: boolean }> = ({ topic, vertical }) => (
  <div style={{ position: 'absolute', top: vertical ? 150 : 44, left: vertical ? 50 : undefined, right: vertical ? undefined : 56, background: 'rgba(15,23,42,.85)', color: C.white, fontSize: vertical ? 34 : 28, fontWeight: 700, padding: '10px 20px', borderLeft: `6px solid ${C.gold}` }}>
    {topic}
  </div>
)

export const AiBadge: React.FC<{ text: string; vertical: boolean }> = ({ text, vertical }) => (
  <div style={{ position: 'absolute', top: vertical ? 230 : 110, left: vertical ? 50 : 56, background: 'rgba(255,255,255,.9)', color: C.navy, fontSize: vertical ? 24 : 20, fontWeight: 700, padding: '6px 12px', borderRadius: 6 }}>
    {text}
  </div>
)

export const LowerThird: React.FC<{ text: string; vertical: boolean }> = ({ text, vertical }) => {
  const frame = useCurrentFrame()
  const { fps } = useVideoConfig()
  const s = spring({ frame, fps, config: { damping: 200 } })
  const x = interpolate(s, [0, 1], [-80, 0])
  return (
    <div style={{ position: 'absolute', left: vertical ? 40 : 56, right: vertical ? 40 : undefined, bottom: vertical ? 330 : 120, transform: `translateX(${x}px)`, opacity: s, display: 'flex', maxWidth: vertical ? undefined : 1300 }}>
      <div style={{ width: 14, background: C.red }} />
      <div style={{ background: 'linear-gradient(90deg, rgba(15,23,42,.95), rgba(22,33,61,.92))', color: C.white, fontSize: vertical ? 44 : 40, fontWeight: 700, padding: vertical ? '18px 24px' : '16px 28px', lineHeight: 1.3 }}>{text}</div>
    </div>
  )
}

export const Ticker: React.FC<{ items: string[]; vertical: boolean; label: string }> = ({ items, vertical, label }) => {
  const frame = useCurrentFrame()
  const line = items.join('   •   ')
  const speed = 3
  const width = Math.max(2000, line.length * (vertical ? 22 : 20))
  const x = -((frame * speed) % (width + 400))
  const h = vertical ? 86 : 72
  return (
    <div style={{ position: 'absolute', left: 0, right: 0, bottom: vertical ? 200 : 0, height: h, display: 'flex', background: C.navy, borderTop: `4px solid ${C.red}`, overflow: 'hidden' }}>
      <div style={{ background: C.red, color: C.white, fontWeight: 800, fontSize: vertical ? 32 : 28, padding: '0 22px', display: 'flex', alignItems: 'center', zIndex: 2, whiteSpace: 'nowrap' }}>{label}</div>
      <div style={{ position: 'relative', flex: 1, overflow: 'hidden' }}>
        <div style={{ position: 'absolute', whiteSpace: 'nowrap', transform: `translateX(${x + 1900}px)`, color: C.white, fontSize: vertical ? 32 : 28, fontWeight: 600, lineHeight: `${h - 4}px` }}>{line}</div>
      </div>
    </div>
  )
}

/** Section label for voice-over shots (e.g. "विश्लेषण"), in the slot the AI badge uses on anchor shots. */
export const SectionTag: React.FC<{ text: string; vertical: boolean }> = ({ text, vertical }) => (
  <div style={{ position: 'absolute', top: vertical ? 230 : 110, left: vertical ? 50 : 56, background: C.red, color: C.white, fontSize: vertical ? 30 : 24, fontWeight: 800, padding: '6px 14px', borderRadius: 4 }}>
    {text}
  </div>
)
