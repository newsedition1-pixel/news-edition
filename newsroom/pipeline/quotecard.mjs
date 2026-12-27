/**
 * Renders a statement card (QuotePoster, 1080x1350 JPEG) and its 6-second Reel/Short (QuoteReel, 1080x1920 MP4) from one card spec
 * { lang, quote, name, nameEn?, qid?, role, date? }. The photo comes from quotephoto.mjs (licensed, reuse-allowed, or none).
 * Returns { poster, reel, photo } with file paths under out/. Posts nothing.
 */
import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { downloadPhoto, findPhoto } from './quotephoto.mjs'
import { makeBed } from './musicbed.mjs'

const log = (...a) => console.log('[quotes]', ...a)

/** Small JPEG frames printed into the log, for review runs (the workflow log is the only place a reviewer can see them). */
export function printStill(file, name, scale) {
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', file, '-vf', scale, '-q:v', '6', `out/${name}-small.jpg`])
  const parts = readFileSync(`out/${name}-small.jpg`).toString('base64').match(/.{1,6000}/g) ?? []
  parts.forEach((p, i) => console.log(`[still ${name} ${i + 1}/${parts.length}] ${p}`))
}

/** `format`: 'reel' renders only the Reel (with music), 'poster' only the poster, 'both' both (review runs). */
export async function renderCard(card, key, { stills = false, format = 'both' } = {}) {
  mkdirSync('out', { recursive: true })
  mkdirSync('public/run', { recursive: true })
  const found = await findPhoto({ name: card.name, nameEn: card.nameEn, qid: card.qid, lang: card.lang })
  let photo
  if (found && (await downloadPhoto(found.url, `public/run/${key}.jpg`, writeFileSync))) {
    photo = `run/${key}.jpg`
    log(`${key}: photo ${found.file} (${found.licence}, ${found.qid})`)
  } else {
    log(`${key}: no reusable photo, card without one`)
  }
  const props = { lang: card.lang === 'en' ? 'en' : 'hi', quote: card.quote, name: card.name, role: card.role ?? '', date: card.date, ...(photo ? { photo } : {}) }
  writeFileSync(`out/${key}-props.json`, JSON.stringify(props))
  const wantPoster = format !== 'reel'
  const wantReel = format !== 'poster'
  if (wantPoster) {
    execFileSync('npx', ['remotion', 'still', 'src/Root.tsx', 'QuotePoster', `out/${key}-poster.png`, `--props=out/${key}-props.json`, '--log=error'], { stdio: 'inherit' })
    execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', `out/${key}-poster.png`, '-q:v', '2', `out/${key}-poster.jpg`])
  }
  let music = null
  if (wantReel) {
    execFileSync('npx', ['remotion', 'render', 'src/Root.tsx', 'QuoteReel', `out/${key}-reel.mp4`, `--props=out/${key}-props.json`, '--codec=h264', '--crf=18', '--log=error'], { stdio: 'inherit' })
    // Background music composed in code for this card (musicbed.mjs): original, so no copyright claim can match it.
    try {
      const bed = makeBed(`out/${key}-music.wav`, key)
      music = `composed bed (${bed.bpm} bpm)`
    } catch (err) {
      log(`${key}: music not made: ${err instanceof Error ? err.message : err}`)
      music = null
    }
    if (music) {
      // The bed under the card, faded in and out, about 6 dB below the old level since 26 Dec 2026 (was 0.9; owner: music too loud).
      execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', `out/${key}-reel.mp4`, '-i', `out/${key}-music.wav`,
        '-filter_complex', '[1:a]atrim=0:6,asetpts=PTS-STARTPTS,volume=0.45[a]',
        '-map', '0:v', '-map', '[a]', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '128k', '-shortest', '-movflags', '+faststart', `out/${key}-reel-a.mp4`])
    } else {
      // Instagram and YouTube want an audio track on a Reel/Short: a silent one when no bed is there.
      execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', `out/${key}-reel.mp4`, '-f', 'lavfi', '-i', 'anullsrc=r=44100:cl=stereo', '-shortest', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '96k', '-movflags', '+faststart', `out/${key}-reel-a.mp4`])
    }
    log(`${key}: Reel music ${music ?? 'none (silent track)'}`)
  }
  if (stills && wantPoster) printStill(`out/${key}-poster.jpg`, `${key}-poster`, 'scale=1080:-2')
  if (stills && wantReel) {
    // Frames every half second, enough to rebuild the Reel as a moving preview.
    for (let i = 0; i < 12; i++) {
      const t = (i * 0.5 + 0.05).toFixed(2)
      execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-ss', t, '-i', `out/${key}-reel-a.mp4`, '-frames:v', '1', `out/${key}-reel-f${i}.png`])
      printStill(`out/${key}-reel-f${i}.png`, `${key}-reel-f${String(i).padStart(2, '0')}`, 'scale=-2:960')
    }
  }
  return { poster: wantPoster ? `out/${key}-poster.jpg` : null, reel: wantReel ? `out/${key}-reel-a.mp4` : null, photo: found ?? null, music }
}

// node pipeline/quotecard.mjs specs/quote-samples.json  -> renders every sample card with review stills.
if (process.argv[1]?.endsWith('quotecard.mjs') && process.argv[2]) {
  const cards = JSON.parse(readFileSync(process.argv[2], 'utf8'))
  for (const [i, card] of cards.entries()) {
    const r = await renderCard(card, `sample-${i + 1}`, { stills: true })
    log(`sample-${i + 1}: ${r.poster}, ${r.reel}${r.photo ? `; caption credit: ${r.photo.credit}` : ''}`)
  }
}
