// Temporary check: which Hindi news feeds answer from a cloud runner, and how many statement lines their reports carry.
const FEEDS = {
  amarujala: 'https://www.amarujala.com/rss/breaking-news.xml',
  amarujala_up: 'https://www.amarujala.com/rss/uttar-pradesh.xml',
  livehindustan_up: 'https://api.livehindustan.com/feeds/rss/uttar-pradesh/rssfeed.xml',
  livehindustan: 'https://api.livehindustan.com/feeds/rss/news/rssfeed.xml',
  jagran: 'https://www.jagran.com/rss/news/national.xml',
  jagran_up: 'https://www.jagran.com/rss/news/uttar-pradesh.xml',
  bbchindi: 'https://feeds.bbci.co.uk/hindi/rss.xml',
  bhaskar: 'https://www.bhaskar.com/rss-v1--category-1061.xml',
  zee: 'https://zeenews.india.com/hindi/rss/india-national-news.xml',
  zee_up: 'https://zeenews.india.com/hindi/rss/india/up-uttarakhand-news.xml',
  abplive: 'https://www.abplive.com/home/feed',
  aajtak: 'https://www.aajtak.in/rssfeeds/?id=home',
  ndtvindia: 'https://feeds.feedburner.com/ndtvkhabar-latest',
  news18_up: 'https://hindi.news18.com/commonfeeds/v1/hin/rss/uttar-pradesh/uttar-pradesh.xml',
  nbt: 'https://navbharattimes.indiatimes.com/rssfeedsdefault.cms',
  jansatta: 'https://www.jansatta.com/feed/',
  tv9: 'https://www.tv9hindi.com/feed',
  patrika_up: 'https://api.patrika.com/rss/uttar-pradesh-news',
}
const UA = 'Mozilla/5.0 (compatible; NewsEditionBot/1.0; +https://newsedition.in/editorial-policy)'
const QUOTE_RE = /["“”'‘’]([^"“”‘’']{20,200})["“”'‘’]/g
const SAID_RE = /(?:ने|उन्होंने)\s+(?:कहा|बताया)\s+कि\s+([^।]{20,200})।/g
for (const [k, url] of Object.entries(FEEDS)) {
  try {
    const r = await fetch(url, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(15000) })
    const x = await r.text()
    const items = [...x.matchAll(/<item[\s>][\s\S]*?<\/item>/g)].map((m) => m[0])
    const links = items.map((i) => (i.match(/<link>(?:<!\[CDATA\[)?\s*([^<\]\s]+)/) || [])[1]).filter(Boolean)
    const dates = items.map((i) => (i.match(/<pubDate>([^<]+)/) || [])[1]).filter(Boolean)
    let page = ''
    if (links[0]) {
      try {
        const p = await fetch(links[0], { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(15000) })
        const h = await p.text()
        const text = h.replace(/<script[\s\S]*?<\/script>/g, ' ').replace(/<[^>]+>/g, ' ')
        page = `page ${p.status} ${h.length}B quotes=${[...text.matchAll(QUOTE_RE)].length} said=${[...text.matchAll(SAID_RE)].length}`
      } catch (e) { page = `page error ${e.message}` }
    }
    console.log(`[diag] ${k}: ${r.status} items=${items.length} newest=${dates[0] ?? '-'} ${page}`)
  } catch (e) {
    console.log(`[diag] ${k}: error ${e.message}`)
  }
}
