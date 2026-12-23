// One-off: original instrumental beds for the statement-card Reels, made with ElevenLabs Music on NewsEdition's own account
// (paid plan: cleared for commercial use, made new, so no other owner can claim them). Prints each MP3 into the log as base64.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
const KEY = process.env.ELEVENLABS_API_KEY
const PROMPTS = [
  'Instrumental news background bed, tense but restrained, soft pulsing synth, light ticking percussion, steady 100 bpm, no vocals, no melody hooks, loops cleanly',
  'Instrumental breaking news style underscore, deep low drone, subtle orchestral strings swell, soft timpani hits, serious mood, no vocals',
  'Instrumental political debate background, modern minimal electronic, warm bass pulse, gentle hi-hats, confident and neutral, no vocals',
  'Instrumental Indian news channel style bed, soft tabla groove with ambient synth pad, serious and modern, no vocals',
  'Instrumental cinematic tension bed, piano ostinato with soft strings, slow build, no vocals, neutral news tone',
  'Instrumental upbeat current-affairs bed, light electronic rhythm, bright plucks, clean and professional, no vocals',
]
mkdirSync('out/music', { recursive: true })
for (const [i, prompt] of PROMPTS.entries()) {
  const res = await fetch('https://api.elevenlabs.io/v1/music?output_format=mp3_44100_128', {
    method: 'POST',
    headers: { 'xi-api-key': KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify({ prompt, music_length_ms: 15000, model_id: 'music_v1', force_instrumental: true }),
  })
  if (!res.ok) {
    console.log(`[music] ${i + 1}: ElevenLabs ${res.status} ${(await res.text()).slice(0, 300)}`)
    continue
  }
  const buf = Buffer.from(await res.arrayBuffer())
  writeFileSync(`out/music/bed-${i + 1}.mp3`, buf)
  const parts = buf.toString('base64').match(/.{1,6000}/g) ?? []
  parts.forEach((p, n) => console.log(`[track bed-${i + 1} ${n + 1}/${parts.length}] ${p}`))
  console.log(`[music] ${i + 1}: ${buf.length} bytes`)
}
