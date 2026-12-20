/**
 * The graphics shown while the voice runs over pictures: headline card, photo with slow zoom,
 * comparison bars, key points, big number, and the "fayde vs nuksan" split card.
 */
import React from 'react'
import { Img, interpolate, spring, staticFile, useCurrentFrame, useVideoConfig } from 'remotion'
import type { Visual } from '../types'
import { C } from '../theme'

const useIn = (delay = 0) => {
  const frame = useCurrentFrame()
  const { fps } = useVideoConfig()
  return spring({ frame: frame - delay, fps, config: { damping: 200 } })
}

const Panel: React.FC<{ children: React.ReactNode; vertical: boolean }> = ({ children, vertical }) => (
  <div style={{ position: 'absolute', inset: vertical ? '320px 50px 420px' : '170px 120px 170px', display: 'flex', flexDirection: 'column', justifyContent: 'center' }}>{children}</div>
)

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
          {v.ai && <div style={{ position: 'absolute', right: vertical ? 40 : 56, top: vertical ? 230 : 110, background: 'rgba(0,0,0,.55)', color: C.white, fontSize: 22, padding: '6px 12px', borderRadius: 6 }}>AI illustration</div>}
          {!v.ai && v.caption && <div style={{ position: 'absolute', right: vertical ? 40 : 56, top: vertical ? 230 : 110, background: 'rgba(0,0,0,.45)', color: C.white, fontSize: 18, padding: '4px 10px', borderRadius: 6 }}>{`Photo: ${v.caption}`}</div>}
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
