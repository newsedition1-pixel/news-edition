// Preview branch only: what one short line costs in each voice model (the character-cost header). Three lines of 60 characters, kept nowhere.
const text = 'सपा ने कांग्रेस को 44 सीटों का प्रस्ताव दिया है।'
for (const [voice, model] of [['y2H4TwIU5I2L0JXOdBeX', 'eleven_v4'], ['y2H4TwIU5I2L0JXOdBeX', 'eleven_v4_turbo'], ['onQAwbsky3pmzMu2uapN', 'eleven_multilingual_v2']]) {
  const r = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${voice}?output_format=mp3_44100_128`, { method: 'POST', headers: { 'xi-api-key': process.env.ELEVENLABS_API_KEY, 'Content-Type': 'application/json' }, body: JSON.stringify({ text, model_id: model, language_code: 'hi' }) })
  const b = r.ok ? (await r.arrayBuffer()).byteLength : (await r.text()).slice(0, 300)
  console.log(`cost ${model}: ${r.status} chars ${text.length} character-cost ${r.headers.get('character-cost')} ${r.ok ? `${(b / 16000).toFixed(2)} s` : b}`)
}
