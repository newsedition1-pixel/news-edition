/**
 * The morning UP bulletin's plan (weekly improvement round, 1 Jan 2027).
 *
 * Why a second edition: in December 2026 three small Hindi channels that upload one long "UP की 25 बड़ी खबरें" video every day passed
 * everything we do on YouTube. One of them, ten days old, had 34,000 to 278,000 views on most videos, uploaded at about 5 AM IST. They open with
 * what a viewer can use (ration dates, scheme status, weather, exams) and only then go to politics and crime. Long videos also
 * bring the watch hours that monetization needs; our Shorts do not.
 *
 * So: 12 to 18 UP stories, useful ones first, each read in 55 to 85 words (the common quality gate takes a bulletin of 8 to 15
 * minutes, and 12 such stories with a few speakers' own words come to about 8); stories from the site's own reports (map and
 * key points on screen) stand beside the agency clips. The same checks as the evening bulletin: facts only from the source, a
 * second call checks every script, an unsupported story is dropped. Pure and unit-tested.
 */
import { UP_WORDS, type BulletinClip, type BulletinLimits } from './bulletinPlan'

export const MORNING: BulletinLimits = { min: 12, max: 18, briefs: 14, briefsOnlyToFill: false, words: [40, 100] }

/** Words of a story the viewer can act on: schemes, ration, exams, weather, holidays, voter list, power, transport. */
export const USEFUL = /(योजना|राशन|पेंशन|छात्रवृत्ति|स्कॉलरशिप|आवेदन|पंजीकरण|रजिस्ट्रेशन|आखिरी तारीख|अंतिम तिथि|ई-?केवाईसी|आयुष्मान|परीक्षा|एडमिट कार्ड|प्रवेश पत्र|रिजल्ट|परिणाम|भर्ती|स्कूल बंद|छुट्टी|अवकाश|मौसम|कोहरा|शीतलहर|बारिश|अलर्ट|मतदाता सूची|वोटर लिस्ट|बिजली|रूट डायवर्जन|हेल्पलाइन|yojana|scheme|ration|pension|scholarship|last date|apply|registration|exam|admit card|result|recruitment|school|holiday|weather|fog|cold wave|voter list|electoral roll|power)/i

export const isUseful = (c: { title: string; text?: string }) => USEFUL.test(c.title)

export function morningPrompt(clips: BulletinClip[], articles: BulletinClip[], note = ''): { system: string; user: string } {
  const row = (c: BulletinClip, n: number) => `${c.id}: ${c.title}${c.text ? ` | ${c.text.replace(/\s+/g, ' ').slice(0, n)}` : ''}`
  return {
    system: [
      'You are the editor of a Hindi morning news bulletin about Uttar Pradesh that people watch before work. You write only from the CLIPS and ARTICLES given; you never add facts.',
      `Pick ${MORNING.min} to ${MORNING.max} different stories that are ABOUT UTTAR PRADESH (as many good ones as there are, never the same event twice, at most two with the same speaker). Leave out stories of other states and national stories with no UP side.`,
      'ORDER: 1) the two to four stories a viewer can use today (a scheme\'s date or status, ration, exams and results, school holidays, weather warnings, voter list, power or traffic); 2) the biggest political and government stories; 3) crime, courts and accidents, told calmly; 4) one or two unusual local stories at the end.',
      'For each pick write:',
      '- "headline": a Hindi headline of at most 9 words, plain and factual.',
      '- "place": the district or city as the source names it; "" if not named.',
      '- "speaker" and "post": the person speaking in a CLIP and their post or party, as its text names them; "" for an article unless it names who said what.',
      '- "points": 2 or 3 key points for the screen, each at most 9 Hindi words, in the order the script says them, only facts in the source.',
      '- "quote": the speaker\'s words COPIED EXACTLY from the source (at most 14 words); "" if none.',
      '- "script": what the narrator reads, 55 to 85 Hindi words in short spoken sentences: what happened and where, then the one detail that matters most, then what it means for the viewer. For a useful story say who it applies to, the date and what to do, only as the source gives it. Articles are in English: write natural spoken Hindi, not a word-by-word translation. No agency or outlet name, no "AI", no exaggeration, no insult, no graphic detail of a crime, no name of a child or of a victim of sexual violence. Write a number with a decimal point in Hindi words, and abbreviations with hyphens (पीआरवी → पी-आर-वी); years and whole numbers stay in digits.',
      ...(note ? [`An earlier version was rejected by the producer for these reasons, so choose and write differently: ${note.replace(/\s+/g, ' ').slice(0, 500)}`] : []),
      'Also write "rundown": the ids of the 3 or 4 biggest picks that are CLIPS, in order; "intro": a welcome of at most 16 Hindi words starting "सुप्रभात।" that names no story; "outro": a Hindi question to the viewer, at most 10 words.',
      'Answer JSON only: {"stories":[{"id":"","headline":"","place":"","speaker":"","post":"","points":[""],"quote":"","script":""}],"rundown":[""],"intro":"","outro":""}.',
    ].join('\n'),
    user: `CLIPS (id: headline | text):\n${clips.map((c) => row(c, 350)).join('\n') || 'none'}\n\nARTICLES (id: headline | text):\n${articles.map((c) => row(c, 700)).join('\n') || 'none'}`,
  }
}

/** True when there is enough about UP to try (saves the model call on a thin day). */
export function enoughForMorning(clips: BulletinClip[], articles: BulletinClip[]): boolean {
  return [...clips, ...articles].filter((c) => UP_WORDS.test(`${c.title}\n${c.text ?? ''}`)).length >= MORNING.min
}

/** The story list with useful stories moved to the front (at most `lead` of them), each group keeping the editor's order. */
export function usefulFirst<T extends { headline: string; script: string }>(stories: T[], lead = 4): T[] {
  const front = stories.filter((s) => USEFUL.test(s.headline)).slice(0, lead)
  return [...front, ...stories.filter((s) => !front.includes(s))]
}
