/**
 * AI illustrations for the news parts (Amit chose "AI tasveerein" on 21 Dec 2026, about $0.40 a video on the
 * site's OpenAI account): one picture per part, two for a long part, at most 8 a video. Each picture slowly zooms
 * and pans, carries "AI illustration" on screen, and replaces the stock clips of its part. Stories about crime,
 * deaths, accidents or victims get no AI picture and no stock clip (graphics and story photos only).
 * On only when NEWSROOM_AI_PICTURES is 1.
 */
import { mkdirSync, writeFileSync } from 'node:fs'

const log = (...a) => console.log('[newsroom]', ...a)
export const aiPicturesOn = () => process.env.NEWSROOM_AI_PICTURES === '1'
const MAX = 8

const SENSITIVE = /\b(kill|killed|killing|murder|dead|death|deaths|died|dies|body|bodies|accident|crash|rape|assault|abuse|suicide|attack|attacked|blast|explosion|terror|terrorist|shooting|shot|stabbed|victim|victims|injured|riot|violence|war|bomb|hostage|kidnap|kidnapped|stampede|collapse)\b|मौत|मृत्यु|मृत|हत्या|दुर्घटना|हादसा|बलात्कार|दुष्कर्म|आत्महत्या|हमला|हमले|धमाका|विस्फोट|आतंक|गोली|घायल|पीड़ित|शव|लाश|दंगा|हिंसा|युद्ध|बम|अपहरण|भगदड़/i
export const sensitiveStory = (...texts) => SENSITIVE.test(texts.filter(Boolean).join(' '))

/** What a part's picture shows: the writer's English scene terms, with the part's headline as a hint. */
export function sceneOf(seg) {
  const terms = (seg.broll ?? []).filter(Boolean).slice(0, 3).join(', ')
  const head = seg.strap || (seg.visual && 'title' in seg.visual ? seg.visual.title : '')
  return [terms, head && `(${head})`].filter(Boolean).join(' ')
}

/** Which parts get how many pictures: every voice-over part one, a part over 20 s two, at most `max` in all. */
export function plan(segments, max = MAX) {
  const parts = segments.filter((s) => s.role === 'vo' && sceneOf(s))
  const out = parts.map((s) => ({ seg: s, n: 1 }))
  let left = max - out.length
  for (const p of out) if (left > 0 && p.seg.duration > 20) { p.n = 2; left-- }
  return out.slice(0, max)
}

/**
 * Draws the pictures through the site (`illustrate(scene, context)` answers a data URI) and puts them on the
 * parts. Returns the line for the descriptions, or '' when none was made.
 */
export async function addAiPictures(spec, { illustrate, context = '', sensitiveText = [] } = {}) {
  if (!aiPicturesOn()) return ''
  if (sensitiveStory(context, ...sensitiveText)) {
    // Stock clips only roughly match a story, which looks careless on a sad one: such stories show graphics
    // and story photos only.
    for (const s of spec.segments) if (s.clips) s.clips = s.clips.filter((c) => !c.src.startsWith('broll/'))
    log('AI pictures: sensitive story (crime, death, accident or victims), so none, and no stock clips')
    return ''
  }
  mkdirSync('public/aipic', { recursive: true })
  const jobs = plan(spec.segments).flatMap(({ seg, n }) => Array.from({ length: n }, (_, i) => ({ seg, i })))
  const made = new Map()
  // Three at a time: each picture takes the image model 10 to 40 seconds.
  for (let k = 0; k < jobs.length; k += 3) {
    await Promise.all(jobs.slice(k, k + 3).map(async ({ seg, i }) => {
      const scene = i === 0 ? sceneOf(seg) : `${sceneOf(seg)}, a different angle, closer view`
      try {
        const uri = await illustrate(scene, context)
        const m = /^data:image\/(jpeg|png);base64,(.+)$/s.exec(uri ?? '')
        if (!m) throw new Error('no picture in the answer')
        const file = `public/aipic/${seg.id}-${i}.${m[1] === 'png' ? 'png' : 'jpg'}`
        writeFileSync(file, Buffer.from(m[2], 'base64'))
        made.set(`${seg.id}-${i}`, file.replace(/^public\//, ''))
      } catch (e) {
        log(`AI picture ${seg.id} ${i + 1}: failed (${e.message.slice(0, 160)})`)
      }
    }))
  }
  let count = 0
  for (const { seg, n } of plan(spec.segments)) {
    const pics = Array.from({ length: n }, (_, i) => made.get(`${seg.id}-${i}`)).filter(Boolean)
    if (!pics.length) continue
    // The pictures replace the stock clips of this part; each shows for half the part (or all of it).
    // A picture has no length of its own: it shows for its whole share of the part, however long the voice runs.
    seg.clips = pics.map((src) => ({ src, duration: 600, image: true, label: 'AI illustration' }))
    count += pics.length
    log(`AI pictures ${seg.id}: ${pics.length} ("${sceneOf(seg).slice(0, 80)}")`)
  }
  return count ? 'Pictures in this video are AI illustrations made for this report, not photos of the event.' : ''
}
