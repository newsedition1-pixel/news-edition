import React from 'react'
import { Composition, registerRoot } from 'remotion'
import { FPS, News, totalFrames } from './News'
import type { VideoSpec } from './types'
import { Lineup, type LineupLook } from './Lineup'
import { Thumbnail, type ThumbProps } from './Thumbnail'
import sample from '../specs/test-hi-canada-cepa.json'
import { QuotePoster, QuoteReel, QUOTE_FPS, QUOTE_REEL_SECONDS, type QuoteProps } from './QuoteCard'

const s = sample as unknown as VideoSpec

const Long: React.FC<{ spec: VideoSpec }> = ({ spec }) => <News spec={spec} />
const Short: React.FC<{ spec: VideoSpec }> = ({ spec }) => <News spec={spec} vertical />

const QUOTE_SAMPLE: QuoteProps = { lang: 'hi', quote: 'नमूना बयान', name: 'नाम', role: 'पद' }

const Root: React.FC = () => (
  <>
    <Composition id="NewsLong" component={Long} width={1920} height={1080} fps={FPS} durationInFrames={totalFrames(s)} defaultProps={{ spec: s }}
      calculateMetadata={({ props }) => ({ durationInFrames: totalFrames(props.spec) })} />
    <Composition id="NewsShort" component={Short} width={1080} height={1920} fps={FPS} durationInFrames={totalFrames(s)} defaultProps={{ spec: s }}
      calculateMetadata={({ props }) => ({ durationInFrames: totalFrames(props.spec) })} />
    <Composition id="Thumbnail" component={Thumbnail} width={1280} height={720} fps={FPS} durationInFrames={1}
      defaultProps={{ lang: 'hi', title: 'कनाडा से 15 साल में 250 अरब डॉलर का निवेश', label: 'भारत-कनाडा समझौता' } as ThumbProps} />
    <Composition id="QuotePoster" component={QuotePoster} width={1080} height={1350} fps={QUOTE_FPS} durationInFrames={1} defaultProps={QUOTE_SAMPLE} />
    <Composition id="QuoteReel" component={QuoteReel} width={1080} height={1920} fps={QUOTE_FPS} durationInFrames={QUOTE_FPS * QUOTE_REEL_SECONDS} defaultProps={QUOTE_SAMPLE} />
    <Composition id="Lineup" component={Lineup} width={1920} height={1080} fps={FPS} durationInFrames={1} defaultProps={{ looks: [] as LineupLook[] }} />
  </>
)

registerRoot(Root)
