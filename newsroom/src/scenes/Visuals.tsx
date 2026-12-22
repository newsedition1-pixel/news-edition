/**
 * The graphics shown while the voice runs over pictures: headline card, photo with slow zoom,
 * comparison bars, key points, big number, and the "fayde vs nuksan" split card.
 */
import React from 'react'
import { Img, OffthreadVideo, Sequence, interpolate, spring, staticFile, useCurrentFrame, useVideoConfig } from 'remotion'
import type { Visual } from '../types'
import { C } from '../theme'
import { SAFE, bandTop } from './Chrome'

const FPS = 30
const src = (p: string) => (/^https?:/.test(p) ? p : staticFile(p))

/**
 * Licensed stock clips played one after another under a part (muted), each with a slow push-in, repeating the list
 * when the part is longer than the clips. Each clip shows for at most `per` seconds so long parts change shot.
 */
export const ClipReel: React.FC<{ clips: { src: string; duration: number; image?: boolean; label?: string }[]; dim: number; labels?: boolean }> = ({ clips, dim, labels = true }) => {
  const { durationInFrames } = useVideoConfig()
  const shots: { src: string; from: number; len: number; image?: boolean; label?: string }[] = []
  // Pictures share the part evenly (one slow move each); video clips change every 4 to 9 seconds.
  const stills = clips.every((c) => c.image)
  const share = durationInFrames / FPS / Math.max(1, clips.length)
  const per = stills ? share + 0.3 : Math.max(4, Math.min(9, share))
  let at = 0
  for (let i = 0; at < durationInFrames && i < 60; i++) {
    const c = clips[i % clips.length]
    const len = Math.max(1, Math.min(Math.round(Math.min(c.duration - 0.2, per) * FPS), durationInFrames - at))
    shots.push({ src: c.src, from: at, len, image: c.image, label: c.label })
    at += len
  }
  return (
    <div style={{ position: 'absolute', inset: 0, overflow: 'hidden', background: '#000' }}>
      {shots.map((s, i) => (
        <Sequence key={i} from={s.from} durationInFrames={s.len}>
          <Shot src={s.src} len={s.len} image={s.image} label={labels ? s.label : undefined} />
        </Sequence>
      ))}
      <div style={{ position: 'absolute', inset: 0, background: `linear-gradient(180deg, rgba(6,11,24,${dim * 0.6}) 0%, rgba(6,11,24,${dim * 0.35}) 45%, rgba(6,11,24,${Math.min(0.85, dim + 0.25)}) 100%)` }} />
    </div>
  )
}

const Shot: React.FC<{ src: string; len: number; image?: boolean; label?: string }> = ({ src: file, len, image, label }) => {
  const frame = useCurrentFrame()
  const { width, height } = useVideoConfig()
  const vertical = height > width
  // A picture moves a little more (slow zoom and drift) so it does not read as a still slide.
  const z = interpolate(frame, [0, len], [1.0, image ? 1.14 : 1.08])
  const drift = image ? interpolate(frame, [0, len], [-1.5, 1.5]) : 0
  const o = interpolate(frame, [0, 6], [0, 1], { extrapolateRight: 'clamp' })
  const style: React.CSSProperties = { position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover', transform: `scale(${z}) translateX(${drift}%)`, opacity: o }
  return (
    <>
      {image ? <Img src={src(file)} style={style} /> : <OffthreadVideo src={src(file)} muted style={style} />}
      {/* Where the picture comes from: "Photo: PIB", or "AI illustration" for a made-up scene (never shown as real). */}
      {label && <div style={{ position: 'absolute', right: vertical ? SAFE.x : 56, top: vertical ? SAFE.top + 86 : 110, zIndex: 5, background: 'rgba(0,0,0,.55)', color: '#fff', fontFamily: 'sans-serif', fontSize: vertical ? 26 : 20, fontWeight: 600, padding: '5px 12px', borderRadius: 6, opacity: o }}>{label}</div>}
    </>
  )
}

const useIn = (delay = 0) => {
  const frame = useCurrentFrame()
  const { fps } = useVideoConfig()
  return spring({ frame: frame - delay, fps, config: { damping: 200 } })
}

/** Where a graphic sits. Over a clip it is a dark glass card (right half of the wide video), else the whole area. */
const PanelCtx = React.createContext(false)
/** True inside the bulletin layout, whose bottom band is taller than the first layout's ticker. */
export const LookCtx = React.createContext(false)
const Panel: React.FC<{ children: React.ReactNode; vertical: boolean }> = ({ children, vertical }) => {
  const overClip = React.useContext(PanelCtx)
  const bulletin = React.useContext(LookCtx)
  if (!bulletin) return <div style={{ position: 'absolute', inset: vertical ? '320px 50px 420px' : '170px 120px 170px', display: 'flex', flexDirection: 'column', justifyContent: 'center' }}>{children}</div>
  // In Shorts the voice-over captions sit just above the band, so graphics stop well above them.
  const bottom = bandTop(vertical) + (vertical ? 250 : 40)
  if (overClip) {
    const box: React.CSSProperties = vertical
      ? { left: SAFE.x, right: SAFE.x, top: 330, bottom }
      : { left: 860, right: 56, top: 150, bottom }
    return (
      <div style={{ position: 'absolute', ...box, display: 'flex', flexDirection: 'column', justifyContent: 'center' }}>
        <div style={{ background: 'rgba(10,16,34,.78)', borderLeft: `8px solid ${C.red}`, borderRadius: 8, padding: vertical ? '30px 30px' : '30px 38px', boxShadow: '0 20px 50px rgba(0,0,0,.45)', zoom: vertical ? 0.9 : 0.78 }}>{children}</div>
      </div>
    )
  }
  return <div style={{ position: 'absolute', top: vertical ? 340 : 160, left: vertical ? SAFE.x : 120, right: vertical ? SAFE.x : 120, bottom, display: 'flex', flexDirection: 'column', justifyContent: 'center' }}>{children}</div>
}

/** A graphic over the part's video clips (the headline card becomes a caption block at the lower left). */
export const VisualOverClip: React.FC<{ v: Visual; vertical: boolean }> = ({ v, vertical }) => {
  const s = useIn(6)
  if (v.kind === 'image') return null
  if (v.kind === 'headline') {
    return (
      // In Shorts the headline sits under the logo, clear of the captions at the bottom.
      <div style={{ position: 'absolute', left: vertical ? SAFE.x : 56, right: vertical ? SAFE.x : 700, ...(vertical ? { top: 320 } : { bottom: bandTop(vertical) + 36 }), opacity: s, transform: `translateY(${(1 - s) * 24}px)` }}>
        {v.kicker && <div style={{ display: 'inline-block', background: C.red, color: C.white, fontSize: vertical ? 32 : 28, fontWeight: 800, padding: '6px 16px', marginBottom: 14 }}>{v.kicker}</div>}
        <div style={{ color: C.white, fontSize: vertical ? 58 : 62, fontWeight: 800, lineHeight: 1.18, textShadow: '0 4px 18px rgba(0,0,0,.8)' }}>{v.title}</div>
      </div>
    )
  }
  return (
    <PanelCtx.Provider value>
      <VisualView v={v} vertical={vertical} />
    </PanelCtx.Provider>
  )
}

const Title: React.FC<{ text: string; vertical: boolean }> = ({ text, vertical }) => {
  const s = useIn()
  return <div style={{ color: C.white, fontSize: vertical ? 62 : 64, fontWeight: 800, marginBottom: 36, opacity: s, transform: `translateY(${(1 - s) * 30}px)`, lineHeight: 1.25 }}>{text}</div>
}

export const VisualView: React.FC<{ v: Visual; vertical: boolean }> = ({ v, vertical }) => {
  const frame = useCurrentFrame()
  const { durationInFrames } = useVideoConfig()
  switch (v.kind) {
    case 'headline': {
      const s = useIn()
      return (
        <Panel vertical={vertical}>
          {v.kicker && <div style={{ alignSelf: 'flex-start', background: C.red, color: C.white, fontSize: vertical ? 40 : 34, fontWeight: 800, padding: '8px 18px', marginBottom: 24, opacity: s }}>{v.kicker}</div>}
          <div style={{ color: C.white, fontSize: vertical ? 84 : 92, fontWeight: 800, lineHeight: 1.2, opacity: s, transform: `scale(${0.96 + 0.04 * s})` }}>{v.title}</div>
        </Panel>
      )
    }
    case 'image': {
      const z = interpolate(frame, [0, durationInFrames], [1.0, 1.12])
      return (
        <div style={{ position: 'absolute', inset: 0, overflow: 'hidden' }}>
          <Img src={/^https?:/.test(v.src) ? v.src : staticFile(v.src)} style={{ width: '100%', height: '100%', objectFit: 'cover', transform: `scale(${z})` }} />
          <div style={{ position: 'absolute', inset: 0, background: 'linear-gradient(180deg, rgba(15,23,42,.25), rgba(15,23,42,.65))' }} />
          {v.ai && <div style={{ position: 'absolute', right: vertical ? SAFE.x : 56, top: vertical ? SAFE.top + 86 : 110, background: 'rgba(0,0,0,.55)', color: C.white, fontSize: 22, padding: '6px 12px', borderRadius: 6 }}>AI illustration</div>}
          {!v.ai && v.caption && <div style={{ position: 'absolute', right: vertical ? SAFE.x : 56, top: vertical ? SAFE.top + 86 : 110, background: 'rgba(0,0,0,.45)', color: C.white, fontSize: 18, padding: '4px 10px', borderRadius: 6 }}>{`Photo: ${v.caption}`}</div>}
        </div>
      )
    }
    case 'compare': {
      const max = Math.max(...v.items.map((i) => i.value))
      return (
        <Panel vertical={vertical}>
          <Title text={v.title} vertical={vertical} />
          {v.items.map((it, i) => {
            const s = useIn(8 + i * 10)
            const w = (it.value / max) * 100 * s
            return (
              <div key={it.label} style={{ marginBottom: vertical ? 28 : 16 }}>
                <div style={{ color: C.grey, fontSize: vertical ? 34 : 28, fontWeight: 600, marginBottom: 6 }}>{it.label}</div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 18 }}>
                  <div style={{ height: vertical ? 56 : 44, width: `${Math.max(w, 2)}%`, maxWidth: '78%', background: it.highlight ? C.red : C.steel, borderRadius: 6 }} />
                  <div style={{ color: C.white, fontSize: vertical ? 44 : 38, fontWeight: 800, opacity: s }}>{it.value} {v.unit}</div>
                </div>
              </div>
            )
          })}
        </Panel>
      )
    }
    case 'points':
      return (
        <Panel vertical={vertical}>
          <Title text={v.title} vertical={vertical} />
          {v.points.map((p, i) => {
            const s = useIn(10 + i * 14)
            return (
              <div key={i} style={{ display: 'flex', gap: 20, alignItems: 'flex-start', marginBottom: 26, opacity: s, transform: `translateX(${(1 - s) * 40}px)` }}>
                <div style={{ minWidth: vertical ? 56 : 50, height: vertical ? 56 : 50, background: C.red, color: C.white, fontWeight: 800, fontSize: vertical ? 34 : 30, display: 'flex', alignItems: 'center', justifyContent: 'center', borderRadius: 6 }}>{i + 1}</div>
                <div style={{ color: C.white, fontSize: vertical ? 46 : 42, fontWeight: 600, lineHeight: 1.35 }}>{p}</div>
              </div>
            )
          })}
        </Panel>
      )
    case 'number': {
      const s = useIn()
      return (
        <Panel vertical={vertical}>
          <div style={{ color: C.gold, fontSize: vertical ? 170 : 190, fontWeight: 800, opacity: s, transform: `scale(${0.8 + 0.2 * s})` }}>{v.value}</div>
          <div style={{ color: C.white, fontSize: vertical ? 54 : 52, fontWeight: 700, lineHeight: 1.3 }}>{v.label}</div>
        </Panel>
      )
    }
    case 'proscons': {
      const col = (label: string, items: string[], color: string, delay: number) => (
        <div style={{ flex: 1, background: 'rgba(255,255,255,.05)', borderTop: `8px solid ${color}`, padding: vertical ? 22 : 32, borderRadius: 8 }}>
          <div style={{ color, fontSize: vertical ? 40 : 46, fontWeight: 800, marginBottom: vertical ? 12 : 20 }}>{label}</div>
          {items.map((t, i) => {
            const s = useIn(delay + i * 14)
            return <div key={i} style={{ color: C.white, fontSize: vertical ? 32 : 36, fontWeight: 600, lineHeight: 1.3, marginBottom: vertical ? 10 : 18, opacity: s, transform: `translateY(${(1 - s) * 20}px)` }}>• {t}</div>
          })}
        </div>
      )
      return (
        <Panel vertical={vertical}>
          <Title text={v.title} vertical={vertical} />
          <div style={{ display: 'flex', flexDirection: vertical ? 'column' : 'row', gap: vertical ? 20 : 28 }}>
            {col(v.prosLabel, v.pros, C.green, 10)}
            {col(v.consLabel, v.cons, C.red, 10 + v.pros.length * 14)}
          </div>
        </Panel>
      )
    }
  }
}
