/**
 * Original background music for the statement-card Reels, composed in code at render time (owner 23 Dec 2026: "reels and post me
 * background music add krdo ... dhyaan rhe ki vahi music add krna jisse strike nhi aaye"). Every bed is synthesised here from sine
 * and noise: no sample, no library track and no song that anyone else owns, so there is nothing for a copyright claim to match.
 * A seed (the card's id) picks the key, chords, tempo and groove, so cards do not all sound alike. Writes a 44.1 kHz stereo WAV.
 */
import { writeFileSync } from 'node:fs'

const RATE = 44100

/** Small deterministic random generator, so one card always gets the same bed. */
function rng(seed) {
  let h = 2166136261
  for (const ch of String(seed)) h = Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0
  return () => {
    h = (h + 0x6d2b79f5) >>> 0
    let t = h
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const midiHz = (m) => 440 * 2 ** ((m - 69) / 12)

/** Chord progressions in scale steps (minor key, news-like: serious, moving). Each chord: root offset in semitones. */
const PROGRESSIONS = [
  [0, -4, 3, -2], // i  VI  III VII
  [0, 3, -2, -4], // i  III VII VI
  [0, -4, -2, 0], // i  VI  VII i
  [0, 5, -4, -2], // i  iv  VI  VII
]
const MINOR = [0, 3, 7] // root, minor third, fifth
const MAJOR = [0, 4, 7]
/** Chords on VI, III and VII are major in a minor key. */
const quality = (offset) => ([-4, 3, -2].includes(offset) ? MAJOR : MINOR)

export function makeBed(file, seed, seconds = 6.5) {
  const rand = rng(seed)
  const n = Math.floor(seconds * RATE)
  const L = new Float32Array(n)
  const R = new Float32Array(n)
  const key = 45 + Math.floor(rand() * 7) // A2 .. D#3 as the bass root
  const bpm = 92 + Math.floor(rand() * 20)
  const beat = 60 / bpm
  const prog = PROGRESSIONS[Math.floor(rand() * PROGRESSIONS.length)]
  const chordLen = beat * 2 // two beats per chord, so a 6-second Reel moves through the progression
  const hatOn = rand() > 0.25
  const arpOn = rand() > 0.35

  const add = (buf, i, v) => { if (i >= 0 && i < n) buf[i] += v }

  // Pad: three chord tones, two slightly detuned sines each, slow swell, panned a little apart.
  for (let i = 0; i < n; i++) {
    const t = i / RATE
    const c = Math.floor(t / chordLen) % prog.length
    const tc = t % chordLen
    const off = prog[c]
    const env = Math.min(1, tc / 0.35) * Math.min(1, (chordLen - tc) / 0.25 + 0.3)
    let l = 0
    let r = 0
    for (const [k, iv] of quality(off).entries()) {
      const f = midiHz(key + 12 + off + iv)
      const a = Math.sin(2 * Math.PI * f * 1.002 * t) + 0.5 * Math.sin(2 * Math.PI * f * 2 * t)
      const b = Math.sin(2 * Math.PI * f * 0.998 * t) + 0.5 * Math.sin(2 * Math.PI * f * 2.003 * t)
      l += (k === 2 ? 0.7 : 1) * a
      r += (k === 0 ? 0.7 : 1) * b
    }
    L[i] += 0.035 * env * l
    R[i] += 0.035 * env * r
  }

  // Bass: the chord root on every eighth note, a short plucked sine with a little second harmonic.
  const eighth = beat / 2
  for (let s = 0; s * eighth < seconds; s++) {
    const t0 = s * eighth
    const off = prog[Math.floor(t0 / chordLen) % prog.length]
    const f = midiHz(key + off)
    const len = Math.floor(eighth * 0.9 * RATE)
    const start = Math.floor(t0 * RATE)
    for (let j = 0; j < len; j++) {
      const t = j / RATE
      const env = Math.exp(-t * 7) * Math.min(1, t / 0.005)
      const v = 0.16 * env * (Math.sin(2 * Math.PI * f * t) + 0.25 * Math.sin(4 * Math.PI * f * t))
      add(L, start + j, v)
      add(R, start + j, v)
    }
  }

  // Kick on beats 1 and 3, soft; a falling sine.
  for (let b = 0; b * beat < seconds; b += 2) {
    const start = Math.floor(b * beat * RATE)
    for (let j = 0; j < 0.22 * RATE; j++) {
      const t = j / RATE
      const f = 50 + 70 * Math.exp(-t * 30)
      const v = 0.32 * Math.exp(-t * 14) * Math.sin(2 * Math.PI * f * t)
      add(L, start + j, v)
      add(R, start + j, v)
    }
  }

  // Hi-hat ticks on the off-beats: filtered noise bursts, quiet, slightly to one side.
  if (hatOn) {
    let prev = 0
    for (let s = 1; s * eighth < seconds; s += 2) {
      const start = Math.floor(s * eighth * RATE)
      for (let j = 0; j < 0.05 * RATE; j++) {
        const noise = rand() * 2 - 1
        const hp = noise - prev // crude high-pass
        prev = noise
        const v = 0.035 * Math.exp(-(j / RATE) * 80) * hp
        add(L, start + j, v * 0.8)
        add(R, start + j, v)
      }
    }
  }

  // Arpeggio: a bell-like pluck over the chord, one note per eighth, up an octave.
  if (arpOn) {
    const pattern = [0, 1, 2, 1]
    for (let s = 0; s * eighth < seconds; s++) {
      const t0 = s * eighth
      const off = prog[Math.floor(t0 / chordLen) % prog.length]
      const f = midiHz(key + 24 + off + quality(off)[pattern[s % pattern.length]])
      const start = Math.floor(t0 * RATE)
      for (let j = 0; j < 0.4 * RATE; j++) {
        const t = j / RATE
        const env = Math.exp(-t * 9) * Math.min(1, t / 0.003)
        const v = 0.045 * env * (Math.sin(2 * Math.PI * f * t) + 0.3 * Math.sin(2 * Math.PI * f * 3.01 * t))
        add(L, start + j, s % 2 ? v * 0.6 : v)
        add(R, start + j, s % 2 ? v : v * 0.6)
      }
    }
  }

  // Gentle low-pass to take the edge off, then fade in and out and keep the peak well below full scale.
  for (const buf of [L, R]) {
    let y = 0
    for (let i = 0; i < n; i++) {
      y += 0.35 * (buf[i] - y)
      buf[i] = y
    }
  }
  let peak = 0
  for (let i = 0; i < n; i++) peak = Math.max(peak, Math.abs(L[i]), Math.abs(R[i]))
  const gain = peak > 0 ? 0.7 / peak : 1
  const data = Buffer.alloc(44 + n * 4)
  data.write('RIFF', 0)
  data.writeUInt32LE(36 + n * 4, 4)
  data.write('WAVEfmt ', 8)
  data.writeUInt32LE(16, 16)
  data.writeUInt16LE(1, 20)
  data.writeUInt16LE(2, 22)
  data.writeUInt32LE(RATE, 24)
  data.writeUInt32LE(RATE * 4, 28)
  data.writeUInt16LE(4, 32)
  data.writeUInt16LE(16, 34)
  data.write('data', 36)
  data.writeUInt32LE(n * 4, 40)
  for (let i = 0; i < n; i++) {
    const t = i / RATE
    const fade = Math.min(1, t / 0.4, (seconds - t) / 0.8)
    data.writeInt16LE(Math.round(Math.max(-1, Math.min(1, L[i] * gain * fade)) * 32767), 44 + i * 4)
    data.writeInt16LE(Math.round(Math.max(-1, Math.min(1, R[i] * gain * fade)) * 32767), 46 + i * 4)
  }
  writeFileSync(file, data)
  return { bpm, key, file }
}
