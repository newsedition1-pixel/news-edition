/**
 * The prompt for one AI illustration in a newsroom video. Pure, unit-tested.
 * The picture shows the situation the part talks about as a generic scene: never a real, named or recognisable
 * person, no written words, logos or brand names, nothing violent or gory.
 */
export function illustrationPrompt(scene: string, context = ''): string {
  const what = scene.replace(/\s+/g, ' ').trim().slice(0, 300)
  if (!what) return ''
  const about = context.replace(/\s+/g, ' ').trim().slice(0, 200)
  return [
    `Editorial illustration for a TV news report, photorealistic, cinematic light, wide 16:9 composition: ${what}.`,
    about ? `The report is about: ${about} (do not write this in the picture).` : '',
    'Show a generic scene: no real, named or recognisable people, no politicians, athletes or celebrities, people only from behind, at a distance or out of focus.',
    'No text, letters, numbers, captions, signs, logos, brand names or watermarks. No violence, injuries, blood or weapons.',
  ].filter(Boolean).join(' ')
}
