/**
 * Words of the morning UP bulletin (1 Jan 2027, ians/morning.mjs): title, description and the line that marks a day's edition as
 * posted. The title carries what people search for every morning: the real date, "UP News Today" and the biggest story. Pure,
 * unit-tested in morning.test.mjs. No agency name; the date is always the day it goes out.
 */
import { chapterLines, hindiDate } from './bulletinText.mjs'

const MONTHS_EN = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
export const englishDate = (day) => {
  const [y, m, d] = day.split('-').map(Number)
  return `${d} ${MONTHS_EN[m - 1]} ${y}`
}

export const morningLine = (day) => `Morning bulletin: ${day}`
export const morningPosted = (uploads, day) => (uploads ?? []).some((u) => String(u?.snippet?.description ?? '').includes(morningLine(day)))

/** "2 January 2027 UP News Today | <biggest story> | यूपी की 14 बड़ी खबरें", at most 100 characters; the story is cut first. */
export function morningTitle(day, hook, n) {
  const head = `${englishDate(day)} UP News Today`
  const tail = `यूपी की ${n} बड़ी खबरें`
  const room = 100 - head.length - tail.length - 6
  let h = String(hook ?? '').replace(/\s+/g, ' ').replace(/[?？।]\s*$/, '').trim()
  if (h.length > room) h = h.slice(0, room).replace(/\s+\S*$/, '').replace(/[\s,:;–-]+$/, '')
  return h.length >= 12 ? `${head} | ${h} | ${tail}` : `${head} | ${tail}`
}

export function morningDescription({ day, n, chapters = [], outro = '' }) {
  const ch = chapterLines(chapters)
  return [
    `${hindiDate(day)} की सुबह: उत्तर प्रदेश की ${n} बड़ी खबरें, काम की खबरें सबसे पहले।`,
    ch.length ? `इस बुलेटिन में:\n${ch.join('\n')}` : '',
    `${outro ? `${outro} ` : ''}कमेंट में बताइए। हर सुबह UP की खबरों के लिए News Edition को सब्सक्राइब करें।`,
    'ताज़ा खबरें: newsedition.in',
    '#UPNews #UttarPradesh #UPNewsToday #HindiNews #NewsEdition',
    morningLine(day),
  ].filter(Boolean).join('\n\n').slice(0, 4900)
}

/** The three headlines on the thumbnail: the first useful or biggest stories whose headline is short enough to read small. */
export const thumbLines = (stories) => stories.map((s) => String(s.headline ?? '').trim()).filter((h) => h.length >= 8 && h.length <= 44).slice(0, 3)
