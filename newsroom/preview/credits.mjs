// Preview branch only: what the two voice/anchor accounts answer about their balance. Reads only, makes nothing, prints no key.
const el = { 'xi-api-key': process.env.ELEVENLABS_API_KEY }, hg = { 'x-api-key': process.env.HEYGEN_API_KEY, accept: 'application/json' }
for (const [name, url, headers] of [
  ['elevenlabs subscription', 'https://api.elevenlabs.io/v1/user/subscription', el],
  ['elevenlabs videos', 'https://api.elevenlabs.io/v1/flows/video?page_size=1', el],
  ['elevenlabs voice Kanika', 'https://api.elevenlabs.io/v1/voices/y2H4TwIU5I2L0JXOdBeX', el],
  ['elevenlabs models', 'https://api.elevenlabs.io/v1/models', el],
  ['heygen me', 'https://api.heygen.com/v3/users/me', hg],
  ['heygen quota', 'https://api.heygen.com/v2/user/remaining_quota', hg],
]) {
  try {
    const r = await fetch(url, { headers, signal: AbortSignal.timeout(20000) })
    let t = await r.text()
    if (name === 'elevenlabs models' && r.ok) t = JSON.parse(t).filter((m) => /v4|v3|flash|turbo|multilingual_v2/.test(m.model_id)).map((m) => `${m.model_id} x${m.model_rates?.character_cost_multiplier} ${m.token_cost_factor ?? ''}`).join(', ')
    console.log(`${name}: ${r.status} ${t.replace(/[\w.+-]+@[\w.-]+/g, '<mail>').slice(0, 700)}`)
  } catch (e) { console.log(`${name}: ${e.message}`) }
}
