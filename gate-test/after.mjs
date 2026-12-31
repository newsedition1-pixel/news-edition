// Test only: the picture of three published clips put into the new frame (their old frame is cut away first).
import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { contactSheets, levelSound, measure, soundParts } from '../newsroom/pipeline/quality.mjs'
mkdirSync('out-gate', { recursive: true })
const T = 1.7
for (const c of JSON.parse(readFileSync('gate-test/after.json', 'utf8'))) {
  execFileSync('curl', ['-fsSL', '-o', 'in.mp4', c.url])
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-ss', String(T), '-i', 'in.mp4', '-vf', 'crop=612:1090:234:470,scale=1080:1924,crop=1080:1920,unsharp', '-c:v', 'libx264', '-crf', '16', '-c:a', 'aac', 'clip.mp4'])
  writeFileSync('caps.json', JSON.stringify(c.segments.map((s) => ({ ...s, start: Math.max(0, s.start - T), end: s.end - T }))))
  const title = c.meta.title.replace(/#\S+/g, '').trim()
  execFileSync('python3', ['newsroom/ians/ians_reel.py', 'clip.mp4', title, 'reel.mp4', '--captions', 'caps.json', ...(c.max ? ['--max', String(c.max - T)] : [])], { stdio: 'inherit' })
  levelSound('reel.mp4')
  const m = measure('reel.mp4')
  writeFileSync(`out-gate/${c.name}.json`, JSON.stringify({ meta: { ...c.meta, id: c.name }, measured: m, sheets: contactSheets('reel.mp4', m, 'clip'), parts: soundParts('reel.mp4', m) }))
  console.log(c.name, m.duration, m.lufs)
}
