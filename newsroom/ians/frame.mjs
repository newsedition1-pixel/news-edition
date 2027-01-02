/**
 * Agency clips that come as a finished Short: the footage stands in a still card with a headline over it. On 2 Jan 2027, 9:30 PM, such a
 * clip (Neha Bora) carried the headline of another story ("ईरान पर हमले को लेकर सपा सांसद…"), and the quality check rightly refused the
 * package. The TV packages write their own headlines, so the card is cut away and only the footage inside it is used.
 */
import { execFileSync } from 'node:child_process'
import { renameSync } from 'node:fs'

const W = 180
const H = 320
/** Mean change, of 255, between moments a tenth of the clip apart: that card 0 to 5 (its blue edge shimmers), the footage in it 16 to 60. */
const STILL = 5

/** Mean change of every row and every column between frames (each a Buffer of w x h grey pixels). */
export function motion(frames, w, h) {
  const rows = new Array(h).fill(0)
  const cols = new Array(w).fill(0)
  for (let k = 1; k < frames.length; k++) for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const d = Math.abs(frames[k][y * w + x] - frames[k - 1][y * w + x])
    rows[y] += d / w / (frames.length - 1)
    cols[x] += d / h / (frames.length - 1)
  }
  return { rows, cols }
}

/**
 * The footage inside a still card as shares of the picture { x, y, w, h }, or null where the clip is no such card: all four sides stay
 * still and the strip on top is high enough for a headline.
 */
export function inner(frames, w = W, h = H) {
  if (frames.length < 3 || frames.some((f) => f.length < w * h)) return null
  const { rows, cols } = motion(frames, w, h)
  const span = (line) => { const a = line.findIndex((v) => v > STILL); const z = line.length - 1 - [...line].reverse().findIndex((v) => v > STILL); return a < 0 ? null : [a, z] }
  const v = span(rows)
  const s = span(cols)
  if (!v || !s) return null
  const [top, bottom] = v
  const [left, right] = s
  const high = bottom - top + 1
  const wide = right - left + 1
  if (top < h * 0.08 || top > h * 0.4 || left < 1 || right > w - 2 || bottom > h - 2 || high < h * 0.45 || wide < w * 0.8) return null
  // On every side the change jumps at the edge. A wall behind a speaker, or a camera on a tripod, has no such edge all round.
  const mean = (line) => line.reduce((x, y) => x + y, 0) / Math.max(1, line.length)
  const edge = (line, out, into) => mean(line.slice(...into)) >= 3 * mean(line.slice(...out))
  if (!edge(rows, [Math.max(0, top - 6), top - 1], [top + 2, top + 8]) || !edge(rows, [bottom + 2, bottom + 8], [bottom - 7, bottom - 1]) || !edge(cols, [Math.max(0, left - 5), left], [left + 2, left + 8]) || !edge(cols, [right + 1, right + 6], [right - 7, right - 1])) return null
  // A little inside the edge: the card's corners are round and its line must not show.
  const [dx, dy] = [0.02 * wide, 0.012 * high]
  return { x: (left + dx) / w, y: (top + dy) / h, w: (wide - 2 * dx) / w, h: (high - 2 * dy) / h }
}

/** Takes the card off the clip at `path`, in place. True when there was one. Never stops a run: a clip that cannot be read stays as it is. */
export function uncard(path, dur) {
  try {
    const at = Array.from({ length: 9 }, (_, k) => dur * (0.1 + 0.1 * k))
    const box = inner(at.map((t) => execFileSync('ffmpeg', ['-v', 'error', '-ss', t.toFixed(2), '-i', path, '-frames:v', '1', '-vf', `scale=${W}:${H},format=gray`, '-f', 'rawvideo', '-'], { stdio: ['ignore', 'pipe', 'ignore'] })))
    if (!box) return false
    const even = (v) => `trunc(${v}/2)*2`
    execFileSync('ffmpeg', ['-y', '-v', 'error', '-i', path, '-vf', `crop=${even(`iw*${box.w.toFixed(4)}`)}:${even(`ih*${box.h.toFixed(4)}`)}:iw*${box.x.toFixed(4)}:ih*${box.y.toFixed(4)}`, '-c:v', 'libx264', '-crf', '16', '-preset', 'veryfast', '-pix_fmt', 'yuv420p', '-c:a', 'copy', `${path}.inner.mp4`], { timeout: 240_000 })
    renameSync(`${path}.inner.mp4`, path)
    return true
  } catch { return false }
}
