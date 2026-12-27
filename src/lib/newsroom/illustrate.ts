/**
 * The prompt for one AI illustration in a newsroom video. Pure, unit-tested.
 * Every picture has the same broadcast look, shows the situation the part talks about as a generic scene and
 * never a real, named or recognisable person. When the story is about a country or its national team, the
 * picture shows that country's real flag and team colours correctly, and a jersey may carry the country's name
 * (Amit asked on 21 Dec 2026: "India ki team hai to India ka logo to hona chahiye"). The crest or logo of a board,
 * league, club, sponsor or brand is never drawn: it is someone's trademark and would suggest they made the video.
 */
export function illustrationPrompt(scene: string, context = ''): string {
  const what = scene.replace(/\s+/g, ' ').trim().slice(0, 300)
  if (!what) return ''
  const about = context.replace(/\s+/g, ' ').trim().slice(0, 200)
  return [
    `Editorial photograph for a professional TV news bulletin, photorealistic, cinematic natural light, 35mm lens, shallow depth of field, calm documentary colour grade, wide 16:9 composition: ${what}.`,
    about ? `The report is about: ${about} (do not write this headline in the picture).` : '',
    'If the story concerns a country, show that country\'s correct national flag where one naturally belongs (a government building, an official event, a national team), at most once (India: the saffron, white and green tricolour with a navy blue Ashoka Chakra), and never a wrong or invented flag.',
    'Only when the story is about a national sports team: its players wear the team\'s correct colours (India: blue kit) and a jersey may show the country name in plain letters, for example "INDIA". In any other story, show no sports kits, players or sports grounds.',
    'Never draw the crest, emblem or logo of a cricket board, sports body, league, club, sponsor, company or brand.',
    'Show a generic scene: no real, named or recognisable people, no politicians, athletes or celebrities, people only from behind, at a distance or out of focus.',
    'Screens, boards, banknotes and papers show only blurred, abstract shapes and charts, never readable numbers or words.',
    'Apart from a country name on a jersey: no text, letters, numbers, captions, signs or watermarks. No violence, injuries, blood or weapons.',
  ].filter(Boolean).join(' ')
}
