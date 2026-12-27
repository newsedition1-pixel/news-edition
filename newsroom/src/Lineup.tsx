/**
 * A contact sheet of HeyGen studio presenters (their own preview pictures), numbered, so the owner can pick one.
 * Rendered as stills by pipeline/lineup.mjs; never published.
 */
import React from 'react'
import { AbsoluteFill, Img } from 'remotion'
import { C } from './theme'

export interface LineupLook {
  n: number
  name: string
  img: string
}

export const Lineup: React.FC<{ looks: LineupLook[] }> = ({ looks }) => (
  <AbsoluteFill style={{ background: C.navy, padding: 24, display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gridTemplateRows: 'repeat(3, 1fr)', gap: 18, fontFamily: 'sans-serif' }}>
    {looks.map((l) => (
      <div key={l.n} style={{ position: 'relative', overflow: 'hidden', borderRadius: 8, background: '#000' }}>
        <Img src={l.img} style={{ width: '100%', height: '100%', objectFit: 'cover', objectPosition: '50% 20%' }} />
        <div style={{ position: 'absolute', left: 0, top: 0, background: C.red, color: C.white, fontSize: 40, fontWeight: 800, padding: '4px 16px' }}>{l.n}</div>
        <div style={{ position: 'absolute', left: 0, right: 0, bottom: 0, background: 'rgba(0,0,0,.65)', color: C.white, fontSize: 22, fontWeight: 700, padding: '4px 10px' }}>{l.name}</div>
      </div>
    ))}
  </AbsoluteFill>
)
