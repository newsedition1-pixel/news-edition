/**
 * One news video, as the newsroom pipeline hands it to the renderer.
 * The script writer fills this from the fact pack; the voice and anchor steps add the media paths and timings.
 */
export type Lang = 'hi' | 'en'

export type Visual =
  | { kind: 'headline'; title: string; kicker?: string }
  | { kind: 'image'; src: string; caption?: string; ai?: boolean }
  | { kind: 'compare'; title: string; unit: string; items: { label: string; value: number; highlight?: boolean }[] }
  | { kind: 'points'; title: string; points: string[] }
  | { kind: 'proscons'; title: string; pros: string[]; cons: string[]; prosLabel: string; consLabel: string }
  | { kind: 'number'; value: string; label: string }

export interface Segment {
  id: string
  /** anchor: the AI anchor is on screen; vo: voice over visuals. */
  role: 'anchor' | 'vo'
  text: string
  /** Seconds. Set from the real voice length once the voice exists; an estimate before that. */
  duration: number
  /** Voice for this segment (mp3 path or URL), when made per segment. */
  audio?: string
  /** The anchor clip for an anchor segment (HeyGen output). Missing = placeholder frame. */
  anchorVideo?: string
  /** Pixel size of the anchor clip, so a clip of another shape than the video is fitted, not blown up. */
  anchorSize?: { w: number; h: number }
  /** The anchor clip has a transparent background (WebM): the renderer puts her in the studio set. */
  anchorAlpha?: boolean
  visual?: Visual
  /** Lower-third line shown during the segment. */
  strap?: string
  /** Licensed stock video clips (paths in public/) played under the segment, in order, muted. */
  clips?: { src: string; duration: number; image?: boolean; label?: string }[]
  /** The writer's stock-footage search terms (used by the pipeline, not drawn). */
  broll?: string[]
}

export interface VideoSpec {
  lang: Lang
  /** Short label of the story for the top-left strap, e.g. "भारत-कनाडा समझौता". */
  topic: string
  segments: Segment[]
  ticker: string[]
  /** Text of the small disclosure badge shown while the anchor is on screen. */
  aiBadge: string
  handle: string
  music?: string
  /** Where the anchor sits across the picture (0 left, 1 right), so the vertical Short keeps her in frame. */
  anchorFocusX?: number
  /** Today's date as shown on screen, e.g. "20 December 2026". */
  dateLine?: string
  /** "bulletin": the TV bulletin layout with licensed clips; absent: the first layout (still used live until approved). */
  look?: 'bulletin'
  /** No presenter: every part is voice over pictures, and the AI badge (now "AI voice") stays on screen. */
  voiceOnly?: boolean
  /**
   * Shorts and Reels: the hook, drawn big over the first spoken part for its first seconds. The voice starts on the
   * first frame (a silent title card lost most viewers in the first 2 to 3 seconds, Dec 2026).
   */
  hook?: { text: string; seconds: number }
}
