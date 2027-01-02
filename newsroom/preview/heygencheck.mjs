// Preview branch only: does HeyGen take this model and these fields for this account? The asset ids do not exist, so nothing can be made or charged.
const H = { 'x-api-key': process.env.HEYGEN_API_KEY, 'Content-Type': 'application/json' }
const none = '00000000-0000-4000-8000-000000000000'
for (const model of ['heygen-avatar-6-turbo', 'no-such-model']) {
  const r = await fetch('https://api.heygen.com/v3/models/avatars', { method: 'POST', headers: H, body: JSON.stringify({ model, audio: { type: 'asset_id', asset_id: none }, reference_images: [{ type: 'asset_id', asset_id: none }], resolution: '1080p', motion_prompt: 'test' }) })
  console.log(`check ${model}: ${r.status} ${(await r.text()).slice(0, 500)}`)
}
const me = await (await fetch('https://api.heygen.com/v3/users/me', { headers: H })).json()
console.log(`check wallet after: ${me.data?.wallet?.remaining_balance}`)
