/**
 * The YouTube thumbnail (1280x720): a picture of the story (licensed photo or clip frame) darkened on the left,
 * the NewsEdition logo, the story label in red and the headline in large type, with one key phrase in gold.
 */
import React from 'react'
import { AbsoluteFill, Img, staticFile } from 'remotion'
import { C, font } from './theme'

export type ThumbProps = {
  lang: 'hi' | 'en'
  /** Big text: the hook, at most about 60 characters. */
  title: string
  /** Story label in the red tag. */
  label: string
  /** Background picture (path under public/ or https URL); a navy studio gradient without one. */
  bg?: string
  /** The picture is AI-made: the thumbnail says so. */
  bgAi?: boolean
}

const src = (p: string) => (/^https?:/.test(p) ? p : staticFile(p))

export const Thumbnail: React.FC<ThumbProps> = ({ lang, title, label, bg, bgAi }) => {
  // Long titles get smaller type so they stay within three lines.
  const size = title.length > 48 ? 70 : title.length > 32 ? 82 : 96
  return (
    <AbsoluteFill style={{ fontFamily: font(lang), background: `radial-gradient(ellipse at 75% 40%, #23356a 0%, ${C.navy} 60%, #050913 100%)` }}>
      {bg && <Img src={src(bg)} style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover' }} />}
      <AbsoluteFill style={{ background: 'linear-gradient(90deg, rgba(5,9,19,.96) 0%, rgba(5,9,19,.88) 42%, rgba(5,9,19,.25) 75%, rgba(5,9,19,.1) 100%)' }} />
      <div style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: 14, background: C.red }} />
      <div style={{ position: 'absolute', top: 34, left: 44, display: 'flex', borderRadius: 4, overflow: 'hidden', boxShadow: '0 8px 28px rgba(0,0,0,.5)' }}>
        <div style={{ background: `linear-gradient(180deg, ${C.red}, ${C.redDark})`, color: C.white, fontWeight: 800, fontSize: 34, padding: '8px 16px', letterSpacing: 1.5 }}>NEWS</div>
        <div style={{ background: C.white, color: C.navy, fontWeight: 800, fontSize: 34, padding: '8px 16px', letterSpacing: 1.5 }}>EDITION</div>
      </div>
      <div style={{ position: 'absolute', left: 44, top: 150, width: 760 }}>
        <div style={{ display: 'inline-block', background: C.red, color: C.white, fontWeight: 800, fontSize: 34, padding: '6px 18px', marginBottom: 22, borderRadius: 3 }}>{label}</div>
        <div style={{ color: C.white, fontWeight: 800, fontSize: size, lineHeight: 1.18, textShadow: '0 4px 18px rgba(0,0,0,.7)' }}>
          <span style={{ borderBottom: `8px solid ${C.gold}` }}>{title}</span>
        </div>
      </div>
      {bg && bgAi && <div style={{ position: 'absolute', right: 30, top: 34, background: 'rgba(0,0,0,.6)', color: C.white, fontSize: 22, padding: '5px 12px', borderRadius: 6 }}>AI illustration</div>}
    </AbsoluteFill>
  )
}
