import { xCaption } from '@/lib/quotes/quotes'

/** True for a caption line that says the video, presenter, voice or pictures are made with AI. */
export function isAiLine(line: string): boolean {
  return /\bAI\b|एआई|कृत्रिम/i.test(line)
}

/**
 * The X text of a newsroom video: its title only, no site link, within 280. Owner 24 Dec 2026 ("ye mention nhi hona
 * chahiye ... aage jo bhi bane usme bhi aisa nahi likha ho"): no X post says the video or its presenter is made by AI,
 * so only the title goes out, and any AI line in it is left out. Facebook, Instagram, Telegram, LinkedIn and YouTube keep the line, and the
 * video itself keeps its on-screen disclosure.
 */
export function newsroomXText(title: string): string {
  const clean = title.split('\n').filter((l) => !isAiLine(l)).join('\n').trim()
  return xCaption(clean || 'NewsEdition')
}
