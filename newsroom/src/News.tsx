/**
 * The full news video (16:9) and its vertical Short (9:16) from one spec.
 * Anchor segments show the AI anchor in the studio; voice-over segments show graphics or pictures.
 */
import React from 'react'
import { AbsoluteFill, Audio, OffthreadVideo, Sequence, interpolate, staticFile, useCurrentFrame, useVideoConfig } from 'remotion'
import type { Segment, VideoSpec } from './types'
import { C, font } from './theme'
import { AiBadge, LogoBug, LowerThird, SectionTag, Ticker, TopicStrap } from './scenes/Chrome'
import { VisualView } from './scenes/Visuals'

export const FPS = 30
/** Media paths in the spec: full URLs stay as they are, other paths are files in public/. */
export const media = (p: string) => (/^https?:/.test(p) ? p : staticFile(p))
export const framesOf = (s: Segment) => Math.max(1, Math.round(s.duration * FPS))

const Studio: React.FC = () => {
  const frame = useCurrentFrame()
  const sweep = interpolate(frame % 300, [0, 300], [-40, 140])
  return (
    <AbsoluteFill style={{ background: `radial-gradient(ellipse at 30% 20%, ${C.navy2} 0%, ${C.navy} 60%, #060B18 100%)` }}>
      <div style={{ position: 'absolute', inset: 0, background: `linear-gradient(115deg, transparent ${sweep - 10}%, rgba(204,0,1,.10) ${sweep}%, transparent ${sweep + 10}%)` }} />
      <div style={{ position: 'absolute', inset: 0, backgroundImage: 'linear-gradient(rgba(255,255,255,.03) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,.03) 1px, transparent 1px)', backgroundSize: '80px 80px' }} />
    </AbsoluteFill>
  )
}

const AnchorShot: React.FC<{ seg: Segment; vertical: boolean; focusX: number }> = ({ seg, vertical, focusX }) => {
  if (seg.anchorVideo) {
    return (
      <AbsoluteFill>
        <OffthreadVideo src={media(seg.anchorVideo)} style={{ width: '100%', height: '100%', objectFit: 'cover', objectPosition: `${Math.round(focusX * 100)}% 50%` }} />
      </AbsoluteFill>
    )
  }
  // Placeholder until the anchor clip exists: a framed slot so the layout can be reviewed.
  return (
    <AbsoluteFill style={{ alignItems: 'center', justifyContent: 'center' }}>
      <div style={{ width: vertical ? 760 : 820, height: vertical ? 1000 : 760, border: `3px dashed ${C.grey}`, borderRadius: 16, display: 'flex', alignItems: 'center', justifyContent: 'center', color: C.grey, fontSize: 40, fontWeight: 700 }}>
        AI ANCHOR
      </div>
    </AbsoluteFill>
  )
}

/** Caption lines, timed by length within the segment (replaced by word timings from the voice step). */
const Captions: React.FC<{ seg: Segment; vertical: boolean }> = ({ seg, vertical }) => {
  const frame = useCurrentFrame()
  const total = framesOf(seg)
  const parts = seg.text.split(/(?<=[।.?!])\s+/).filter(Boolean)
  const lens = parts.map((p) => p.length)
  const sum = lens.reduce((a, b) => a + b, 0) || 1
  let acc = 0
  let current = parts[0] ?? ''
  for (let i = 0; i < parts.length; i++) {
    const end = acc + (lens[i] / sum) * total
    if (frame < end) { current = parts[i]; break }
    acc = end
  }
  if (!current) return null
  return (
    <div style={{ position: 'absolute', left: vertical ? 50 : 200, right: vertical ? 50 : 200, bottom: vertical ? 300 : 92, textAlign: 'center' }}>
      <span style={{ background: 'rgba(0,0,0,.6)', color: C.white, fontSize: vertical ? 46 : 38, fontWeight: 700, lineHeight: 1.5, padding: '6px 14px', boxDecorationBreak: 'clone', WebkitBoxDecorationBreak: 'clone' }}>{current}</span>
    </div>
  )
}

const SegmentView: React.FC<{ seg: Segment; spec: VideoSpec; vertical: boolean }> = ({ seg, spec, vertical }) => (
  <AbsoluteFill>
    {seg.role === 'anchor' ? <AnchorShot seg={seg} vertical={vertical} focusX={spec.anchorFocusX ?? 0.72} /> : seg.visual ? <VisualView v={seg.visual} vertical={vertical} /> : null}
    {seg.role === 'anchor' && <AiBadge text={spec.aiBadge} vertical={vertical} />}
    {seg.strap && seg.role === 'anchor' && <LowerThird text={seg.strap} vertical={vertical} />}
    {seg.strap && seg.role === 'vo' && <SectionTag text={seg.strap} vertical={vertical} />}
    {seg.role === 'vo' && <Captions seg={seg} vertical={vertical} />}
    {seg.audio && <Audio src={media(seg.audio)} />}
  </AbsoluteFill>
)

export const News: React.FC<{ spec: VideoSpec; vertical?: boolean }> = ({ spec, vertical = false }) => {
  const { width } = useVideoConfig()
  let from = 0
  return (
    <AbsoluteFill style={{ fontFamily: font(spec.lang), width }}>
      <Studio />
      {spec.segments.map((seg) => {
        const d = framesOf(seg)
        const el = (
          <Sequence key={seg.id} from={from} durationInFrames={d} name={seg.id}>
            <SegmentView seg={seg} spec={spec} vertical={vertical} />
          </Sequence>
        )
        from += d
        return el
      })}
      {spec.music && <Audio src={media(spec.music)} volume={0.08} loop />}
      <LogoBug vertical={vertical} />
      <TopicStrap topic={spec.topic} vertical={vertical} />
      <Ticker items={spec.ticker} vertical={vertical} label={spec.lang === 'hi' ? 'ताज़ा' : 'LATEST'} />
    </AbsoluteFill>
  )
}

export const totalFrames = (spec: VideoSpec) => spec.segments.reduce((a, s) => a + framesOf(s), 0)
