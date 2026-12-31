/**
 * Words of the daily UP bulletin (owner 31 Dec 2026, YouTube monetization plan, "Taiyaar karo"): the title, the description with
 * YouTube chapters, and the line that marks a day's bulletin as posted. Pure, unit-tested (bulletinText.test.mjs).
 * No agency name anywhere (owner 30 Dec 2026). Chapters: YouTube needs the first at 0:00, at least 3, each at least 10 s.
 */

const MONTHS = ['जनवरी', 'फ़रवरी', 'मार्च', 'अप्रैल', 'मई', 'जून', 'जुलाई', 'अगस्त', 'सितंबर', 'अक्टूबर', 'नवंबर', 'दिसंबर']

/** The IST day (YYYY-MM-DD) of a time. */
export function istDay(now = Date.now()) {
  return new Date(now + 330 * 60_000).toISOString().slice(0, 10)
}

/** "31 दिसंबर" for 2026-12-31. */
export function hindiDate(day) {
  const [, m, d] = day.split('-').map(Number)
  return `${d} ${MONTHS[m - 1]}`
}

/** The line in the description that marks this day's bulletin as posted. */
export const bulletinLine = (day) => `Bulletin: ${day}`

/** True when the channel's recent uploads already carry this day's bulletin. */
export function bulletinPosted(uploads, day) {
  return (uploads ?? []).some((u) => String(u?.snippet?.description ?? '').includes(bulletinLine(day)))
}

/** m:ss or h:mm:ss, as YouTube reads chapters. */
export function stamp(sec) {
  const s = Math.max(0, Math.floor(sec))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const r = String(s % 60).padStart(2, '0')
  return h ? `${h}:${String(m).padStart(2, '0')}:${r}` : `${m}:${r}`
}

/**
 * Chapter lines from the renderer's list [{ start, title }]: the first is forced to 0:00, chapters closer than 10 s to the next
 * are merged away, titles are cut to 60 characters. Fewer than 3 chapters: none (YouTube would ignore them anyway).
 */
export function chapterLines(chapters) {
  const list = (chapters ?? []).filter((c) => c && Number.isFinite(c.start) && c.title).map((c) => ({ start: c.start, title: String(c.title).replace(/\s+/g, ' ').trim().slice(0, 60) }))
  if (!list.length) return []
  list[0].start = 0
  const kept = []
  for (const c of list) {
    if (kept.length && c.start - kept[kept.length - 1].start < 10) continue
    kept.push(c)
  }
  return kept.length >= 3 ? kept.map((c) => `${stamp(c.start)} ${c.title}`) : []
}

export function bulletinTitle(day, hook) {
  const h = String(hook ?? '').replace(/\s+/g, ' ').replace(/[?？]\s*$/, '').trim()
  const head = `UP बुलेटिन ${hindiDate(day)}`
  return (h ? `${head}: ${h}` : `${head}: आज की बड़ी खबरें`).slice(0, 100)
}

export function bulletinDescription({ day, intro = '', chapters = [], outro = '' }) {
  const ch = chapterLines(chapters)
  return [
    intro || `${hindiDate(day)} की उत्तर प्रदेश की बड़ी खबरें, एक वीडियो में।`,
    ch.length ? `इस बुलेटिन में:\n${ch.join('\n')}` : '',
    `${outro ? `${outro} ` : ''}कमेंट में बताइए। हर रात UP की बड़ी खबरों के लिए News Edition को सब्सक्राइब करें।`,
    'ताज़ा खबरें: newsedition.in',
    '#NewsEdition #UPNews #UttarPradesh #UPElection #HindiNews',
    bulletinLine(day),
  ].filter(Boolean).join('\n\n').slice(0, 4900)
}
