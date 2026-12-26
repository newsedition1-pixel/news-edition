/**
 * The full news video (16:9) and its vertical Short (9:16) from one spec.
 * Anchor segments show the AI anchor in the studio; voice-over segments show graphics or pictures.
 */
import React from 'react'
import { AbsoluteFill, Audio, OffthreadVideo, Sequence, interpolate, staticFile, useCurrentFrame, useVideoConfig } from 'remotion'
import type { Segment, VideoSpec } from './types'
import { C, font } from './theme'
import { AiBadge, DateLine, HeadlineBand, HookOverlay, LogoBug, SAFE, Ticker, Wipe, bandTop } from './scenes/Chrome'
import * as Classic from './scenes/ChromeClassic'
import { ClipReel, LookCtx, VisualOverClip, VisualView } from './scenes/Visuals'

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

/**
 * The NewsEdition studio set behind a cut-out presenter: a lit navy wall with the logo, and a screen showing the
 * story (its first licensed clip, else its headline). She stands left of the screen in the wide video, and in front
 * of it in the Short.
 */
const StudioSet: React.FC<{ spec: VideoSpec; vertical: boolean }> = ({ spec, vertical }) => {
  const frame = useCurrentFrame()
  // The screen shows no AI scene (it would carry no label there).
  const firstClips = spec.segments.map((s) => s.clips?.filter((c) => c.label !== 'AI illustration')).find((c) => c?.length)
  const headline = spec.segments.map((s) => s.visual).find((v) => v && v.kind === 'headline')
  const screen: React.CSSProperties = vertical
    ? { left: 60, right: 60, top: 250, height: 330 }
    : { left: 1060, right: 70, top: 170, bottom: bandTop(false) + 60 }
  const glow = 0.5 + 0.15 * Math.sin(frame / 25)
  return (
    <AbsoluteFill style={{ background: `radial-gradient(ellipse at ${vertical ? '50% 75%' : '28% 60%'}, #1d2d57 0%, ${C.navy} 55%, #050913 100%)` }}>
      {/* light columns of the set */}
      {[0.08, 0.22, 0.78, 0.92].map((x) => (
        <div key={x} style={{ position: 'absolute', top: 0, bottom: 0, left: `${x * 100}%`, width: vertical ? 18 : 26, background: `linear-gradient(180deg, rgba(204,0,1,${glow}), rgba(204,0,1,0) 70%)`, filter: 'blur(6px)' }} />
      ))}
      <div style={{ position: 'absolute', left: 0, right: 0, bottom: bandTop(vertical), height: vertical ? 340 : 260, background: 'linear-gradient(0deg, rgba(0,0,0,.55), transparent)' }} />
      <div style={{ position: 'absolute', ...screen, borderRadius: 10, overflow: 'hidden', border: '3px solid rgba(255,255,255,.18)', boxShadow: `0 0 60px rgba(204,0,1,.35), 0 20px 60px rgba(0,0,0,.6)`, background: '#000' }}>
        {firstClips ? (
          <ClipReel clips={firstClips} dim={0.1} labels={false} />
        ) : (
          <AbsoluteFill style={{ background: `linear-gradient(135deg, ${C.red}, ${C.redDark} 45%, ${C.navy})`, padding: vertical ? 34 : 46, justifyContent: vertical ? 'flex-start' : 'flex-end' }}>
            <div style={{ color: C.white, fontWeight: 800, fontSize: vertical ? 30 : 30, letterSpacing: 2, opacity: 0.85 }}>NEWS EDITION</div>
            <div style={{ color: C.white, fontWeight: 800, fontSize: vertical ? 44 : 52, lineHeight: 1.2, marginTop: 10 }}>{headline && 'title' in headline ? headline.title : spec.topic}</div>
          </AbsoluteFill>
        )}
      </div>
    </AbsoluteFill>
  )
}

const AnchorShot: React.FC<{ seg: Segment; vertical: boolean; focusX: number; spec?: VideoSpec }> = ({ seg, vertical, focusX, spec }) => {
  const { width, height } = useVideoConfig()
  if (seg.anchorVideo && seg.anchorAlpha && spec) {
    // Her own framing, fitted to the area beside (wide) or in front of (Short) the screen, feet at the band.
    const area: React.CSSProperties = vertical
      ? { left: 0, right: 0, top: 560, bottom: bandTop(true) }
      : { left: 40, width: 1040, top: 120, bottom: bandTop(false) }
    return (
      <AbsoluteFill>
        <StudioSet spec={spec} vertical={vertical} />
        <div style={{ position: 'absolute', ...area }}>
          <OffthreadVideo src={media(seg.anchorVideo)} transparent style={{ width: '100%', height: '100%', objectFit: 'contain', objectPosition: '50% 100%' }} />
        </div>
      </AbsoluteFill>
    )
  }
  if (seg.anchorVideo) {
    const clip = seg.anchorSize ? seg.anchorSize.w / seg.anchorSize.h : width / height
    const frameShape = width / height
    // A clip narrower than the frame (a portrait clip in the wide video) is shown whole at full height, over a
    // blurred copy of itself, instead of being blown up until only her chest fills the screen.
    if (clip < frameShape * 0.85) {
      return (
        <AbsoluteFill style={{ overflow: 'hidden' }}>
          <OffthreadVideo src={media(seg.anchorVideo)} muted style={{ position: 'absolute', inset: -40, width: 'calc(100% + 80px)', height: 'calc(100% + 80px)', objectFit: 'cover', filter: 'blur(28px) brightness(.55)' }} />
          <OffthreadVideo src={media(seg.anchorVideo)} style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'contain', objectPosition: `${Math.round(focusX * 100)}% 50%` }} />
        </AbsoluteFill>
      )
    }
    return (
      <AbsoluteFill>
        <OffthreadVideo src={media(seg.anchorVideo)} style={{ width: '100%', height: '100%', objectFit: 'cover', objectPosition: `${Math.round(focusX * 100)}% ${vertical ? 30 : 50}%` }} />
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
    <div style={{ position: 'absolute', left: SAFE.x - 10, right: SAFE.x - 10, bottom: bandTop(vertical) + 30, textAlign: 'center' }}>
      <span style={{ background: 'rgba(0,0,0,.66)', color: C.white, fontSize: 42, fontWeight: 700, lineHeight: 1.45, padding: '6px 14px', boxDecorationBreak: 'clone', WebkitBoxDecorationBreak: 'clone' }}>{current}</span>
    </div>
  )
}

/** What fills the picture during a part: the presenter, licensed clips with the graphic over them, or the graphic. */
const SegmentPicture: React.FC<{ seg: Segment; spec: VideoSpec; vertical: boolean }> = ({ seg, spec, vertical }) => {
  if (seg.role === 'anchor') return <AnchorShot seg={seg} vertical={vertical} focusX={spec.anchorFocusX ?? 0.72} spec={spec} />
  if (seg.clips?.length) {
    const graphic = seg.visual && seg.visual.kind !== 'headline' && seg.visual.kind !== 'image'
    return (
      <AbsoluteFill>
        <ClipReel clips={seg.clips} dim={graphic ? 0.45 : 0.15} />
        {seg.visual && <VisualOverClip v={seg.visual} vertical={vertical} />}
      </AbsoluteFill>
    )
  }
  return seg.visual ? <VisualView v={seg.visual} vertical={vertical} /> : null
}

/** The headline in the band: the part's strap, else the title of its graphic. */
const headlineOf = (seg: Segment) => seg.strap ?? (seg.visual && 'title' in seg.visual ? seg.visual.title : undefined)

const SegmentView: React.FC<{ seg: Segment; spec: VideoSpec; vertical: boolean }> = ({ seg, spec, vertical }) => (
  <AbsoluteFill>
    <SegmentPicture seg={seg} spec={spec} vertical={vertical} />
    {(seg.role === 'anchor' || spec.voiceOnly) && <AiBadge text={spec.aiBadge} vertical={vertical} />}
    {/* Sound-off viewers of Shorts and Reels read the voice-over; the wide video shows the headline band only. */}
    {vertical && seg.role === 'vo' && seg.text && <Captions seg={seg} vertical={vertical} />}
    <HeadlineBand label={spec.topic} text={headlineOf(seg)} vertical={vertical} />
    {seg.audio && <Audio src={media(seg.audio)} />}
  </AbsoluteFill>
)

/** The first layout, kept for the live videos until the bulletin layout is approved. */
const ClassicCaptions: React.FC<{ seg: Segment; vertical: boolean }> = ({ seg, vertical }) => {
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

const ClassicSegmentView: React.FC<{ seg: Segment; spec: VideoSpec; vertical: boolean }> = ({ seg, spec, vertical }) => (
  <AbsoluteFill>
    {seg.role === 'anchor' ? <AnchorShot seg={seg} vertical={vertical} focusX={spec.anchorFocusX ?? 0.72} /> : seg.visual ? <VisualView v={seg.visual} vertical={vertical} /> : null}
    {seg.role === 'anchor' && <Classic.AiBadge text={spec.aiBadge} vertical={vertical} />}
    {seg.strap && seg.role === 'anchor' && <Classic.LowerThird text={seg.strap} vertical={vertical} />}
    {seg.strap && seg.role === 'vo' && <Classic.SectionTag text={seg.strap} vertical={vertical} />}
    {seg.role === 'vo' && <ClassicCaptions seg={seg} vertical={vertical} />}
    {seg.audio && <Audio src={media(seg.audio)} />}
  </AbsoluteFill>
)

export const News: React.FC<{ spec: VideoSpec; vertical?: boolean }> = ({ spec, vertical = false }) =>
  spec.look === 'bulletin' ? <Bulletin spec={spec} vertical={vertical} /> : <ClassicNews spec={spec} vertical={vertical} />

const ClassicNews: React.FC<{ spec: VideoSpec; vertical: boolean }> = ({ spec, vertical }) => {
  const { width } = useVideoConfig()
  let from = 0
  return (
    <AbsoluteFill style={{ fontFamily: font(spec.lang), width }}>
      <Studio />
      {spec.segments.map((seg) => {
        const d = framesOf(seg)
        const el = (
          <Sequence key={seg.id} from={from} durationInFrames={d} name={seg.id}>
            <ClassicSegmentView seg={seg} spec={spec} vertical={vertical} />
          </Sequence>
        )
        from += d
        return el
      })}
      {spec.music && <Audio src={media(spec.music)} volume={0.04} loop />}
      <Classic.LogoBug vertical={vertical} />
      <Classic.TopicStrap topic={spec.topic} vertical={vertical} />
      <Classic.Ticker items={spec.ticker} vertical={vertical} label={spec.lang === 'hi' ? 'ताज़ा' : 'LATEST'} />
    </AbsoluteFill>
  )
}

const Bulletin: React.FC<{ spec: VideoSpec; vertical: boolean }> = ({ spec, vertical }) => {
  const { width } = useVideoConfig()
  let from = 0
  return (
    <AbsoluteFill style={{ fontFamily: font(spec.lang), width }}>
      <Studio />
      {spec.segments.map((seg) => {
        const d = framesOf(seg)
        const el = (
          <Sequence key={seg.id} from={from} durationInFrames={d} name={seg.id}>
            <LookCtx.Provider value>
              <SegmentView seg={seg} spec={spec} vertical={vertical} />
            </LookCtx.Provider>
          </Sequence>
        )
        from += d
        return el
      })}
      {spec.music && <Audio src={media(spec.music)} volume={0.04} loop />}
      <LogoBug vertical={vertical} />
      <DateLine text={spec.dateLine} vertical={vertical} />
      <Ticker items={spec.ticker} vertical={vertical} label={spec.lang === 'hi' ? 'ताज़ा' : 'LATEST'} />
      {vertical && spec.hook?.text && (
        <Sequence from={0} durationInFrames={Math.max(1, Math.round(spec.hook.seconds * FPS))} name="hook">
          <HookOverlay text={spec.hook.text} frames={Math.max(1, Math.round(spec.hook.seconds * FPS))} />
        </Sequence>
      )}
      {/* A wipe over every cut between two parts, centred on the cut. */}
      {cuts(spec).map((at) => (
        <Sequence key={`wipe-${at}`} from={Math.max(0, at - 8)} durationInFrames={16}>
          <Wipe />
        </Sequence>
      ))}
    </AbsoluteFill>
  )
}

const cuts = (spec: VideoSpec) => {
  const out: number[] = []
  let at = 0
  spec.segments.forEach((s, i) => {
    if (i > 0) out.push(at)
    at += framesOf(s)
  })
  return out
}

export const totalFrames = (spec: VideoSpec) => spec.segments.reduce((a, s) => a + framesOf(s), 0)
