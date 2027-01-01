"""
NewsEdition Magazine: turns one issue file (issues/YYYY-MM.json) and its photos into a 40-page print PDF, laid out like the
November 2026 issue the owner approved: A4 with 3 mm bleed on every side (216 x 303 mm pages, trimmed to 210 x 297), Lora and
Open Sans embedded, photos at up to 300 dpi, one story to a page.

  1 cover (owner's artwork, month line redrawn)   2 In this issue      3 The month at a glance   4 The month in twelve numbers
  5 .. 35 stories, one page each                  36 Quotes of the month  37 Quiz  38 Next month's watch  39 Credits and about
  40 back cover (owner's artwork)

A story that would run past its page is fitted: the body type steps down a little, then the last paragraph is dropped, so every
story stays on one page and the issue always has exactly 40 pages. Usage:

  python render.py issues/2026-12.json photos-dir out-dir
"""
from __future__ import annotations

import calendar
import datetime as dt
import html
import json
import re
import sys
from pathlib import Path

from weasyprint import CSS, HTML
from weasyprint.formatting_structure import boxes
from weasyprint.text.fonts import FontConfiguration

HERE = Path(__file__).parent
FONTS = HERE / 'fonts'
PAGES = 40
STORY_FIRST = 5
STORY_SLOTS = 31  # pages 5..35

SECTIONS = {
    'up': ('Uttar Pradesh', '#e4572e'),
    'india': ('India', '#d71f2b'),
    'world': ('World', '#1f5fbf'),
    'economy': ('Economy', '#e8891a'),
    'sport': ('Sport', '#2f9e44'),
    'technology': ('Technology', '#0b2a55'),
    'culture': ('Screen', '#8e3fb5'),
    'extras': ('Extras', '#0b2a55'),
    'issue': ('This issue', '#0b2a55'),
}
NAVY = '#0b2a55'
RED = '#d71f2b'

e = lambda s: html.escape(str(s), quote=True)  # noqa: E731


def fonts_css() -> str:
    faces = [('Lora', 400, 'normal', 'Lora-400'), ('Lora', 500, 'normal', 'Lora-500'), ('Lora', 600, 'normal', 'Lora-600'),
             ('Lora', 700, 'normal', 'Lora-700'), ('Lora', 400, 'italic', 'Lora-Italic-400'), ('Lora', 600, 'italic', 'Lora-Italic-600'),
             ('Open Sans', 400, 'normal', 'OpenSans-400'), ('Open Sans', 600, 'normal', 'OpenSans-600'),
             ('Open Sans', 700, 'normal', 'OpenSans-700'), ('Open Sans', 800, 'normal', 'OpenSans-800')]
    return ''.join(f"@font-face{{font-family:'{f}';font-weight:{w};font-style:{s};src:url('{(FONTS / (n + '.ttf')).as_uri()}')}}"
                   for f, w, s, n in faces)


BASE_CSS = """
@page { size: 216mm 303mm; margin: 17mm 15mm 21mm 15mm; }
@page full { margin: 0; }
* { box-sizing: border-box; }
html { font-family: 'Lora'; color: #1b2433; font-size: 9.6pt; line-height: 1.45; }
body { margin: 0; }
.run { position: fixed; top: -9mm; left: 0; right: 0; height: 6mm; font: 600 6.6pt 'Open Sans'; letter-spacing: .14em;
       text-transform: uppercase; color: #6b7686; display: flex; justify-content: space-between; align-items: center; }
.run .sec { color: #0b2a55; white-space: nowrap; } .run > span { white-space: nowrap; }
.run .sq { width: 2.6mm; height: 2.6mm; display: inline-block; margin-right: 2.2mm; vertical-align: -0.3mm; }
.foot { position: fixed; bottom: -13mm; left: 0; right: 0; height: 9mm; display: block;
        font: 600 6.6pt 'Open Sans'; letter-spacing: .1em; color: #6b7686; border-top: 0.3pt solid #d5dae2; padding-top: 2mm; }
.foot b { color: #0b2a55; letter-spacing: .14em; }
.pn { position: absolute; right: 0; top: 1.3mm; width: 6.4mm; height: 6.4mm; border-radius: 3.2mm; color: #fff; font: 700 7.4pt/6.4mm 'Open Sans'; text-align: center; letter-spacing: 0; }
.kicker { font: 700 7.4pt 'Open Sans'; letter-spacing: .18em; text-transform: uppercase; margin: 0 0 1.6mm; }
h1 { font: 700 24pt/1.12 'Lora'; color: #0b2a55; margin: 0 0 2.4mm; letter-spacing: -.005em; }
.stand { font: italic 400 11.4pt/1.42 'Lora'; color: #34405a; margin: 0 0 3.6mm; padding-bottom: 3.4mm; border-bottom: 0.4pt solid #cfd6e0; }
.hero { width: 100%; height: 88mm; object-fit: cover; display: block; border-radius: 1.2mm; }
.cap { font: 400 6.8pt/1.35 'Open Sans'; color: #59647a; margin: 1.6mm 0 3.6mm; }
.cap b { font-weight: 700; letter-spacing: .14em; margin-right: 1.6mm; }
.top2 { display: flex; gap: 6mm; margin-bottom: 1mm; align-items: flex-end; }
.top2 .txt { flex: 1; display: block; }
.top2 .por { width: 66mm; }
.top2 .por img { width: 66mm; height: 82mm; object-fit: cover; object-position: 50% 22%; border-radius: 1.2mm; display: block; }
.top2 h1 { font-size: 25pt; }
.body { columns: 2; column-gap: 7mm; text-align: justify; hyphens: auto; }
.body p { margin: 0 0 2.2mm; orphans: 2; widows: 2; }
.dc { float: left; display: block; font: 700 31pt/0.86 'Lora'; padding: 0.8mm 1.6mm 0 0; }
.body h3 { font: 700 7pt 'Open Sans'; letter-spacing: .16em; text-transform: uppercase; margin: 3mm 0 1.4mm; break-after: avoid; }
.body ul { margin: 0 0 2.2mm; padding-left: 4mm; } .body li { margin-bottom: 1mm; }
.extras { display: flex; gap: 6mm; align-items: stretch; margin-top: 2mm; } .extras > div { flex: 1; }
.quote { break-inside: avoid; margin: 3.4mm 0 0; padding: 2.6mm 0 2.6mm 4mm; border-left: 1.2mm solid; font: italic 600 11pt/1.35 'Lora';
         color: #0b2a55; text-align: left; }
.quote span { display: block; font: 600 6.8pt 'Open Sans'; letter-spacing: .1em; text-transform: uppercase; color: #6b7686; margin-top: 1.6mm; font-style: normal; }
.fact { break-inside: avoid; margin-top: 3.4mm; background: #f2f5f9; border-radius: 1.2mm; padding: 3mm 4mm; font: 400 8pt/1.35 'Open Sans'; }
.fact .t { font: 700 6.8pt 'Open Sans'; letter-spacing: .16em; text-transform: uppercase; margin-bottom: 1.6mm; }
.fact table { width: 100%; border-collapse: collapse; }
.fact td { padding: 1.2mm 0; border-bottom: 0.3pt solid #d5dae2; vertical-align: top; }
.fact tr:last-child td { border-bottom: 0; }
.fact td.v { text-align: right; font-weight: 700; color: #0b2a55; white-space: nowrap; padding-left: 4mm; }
.chart { break-inside: avoid; margin-top: 3mm; font: 400 7.6pt 'Open Sans'; }
.chart .t { font: 700 6.8pt 'Open Sans'; letter-spacing: .16em; text-transform: uppercase; margin-bottom: 1.6mm; }
.bar { display: flex; align-items: center; gap: 2mm; margin: 1mm 0; }
.bar .l { width: 18mm; } .bar .b { height: 3.6mm; border-radius: .6mm; } .bar .n { font-weight: 700; color: #0b2a55; }
.sectitle { font: 700 7.4pt 'Open Sans'; letter-spacing: .18em; text-transform: uppercase; margin: 0 0 1.4mm; }
h2.big { font: 700 30pt/1.1 'Lora'; color: #0b2a55; margin: 0 0 2mm; }
.sub { font: italic 400 11pt 'Lora'; color: #34405a; margin: 0 0 5mm; padding-bottom: 4mm; border-bottom: 0.4pt solid #cfd6e0; }
.full { page: full; width: 216mm; height: 303mm; display: block; }
"""


def ns(page: int) -> str:
    return f'<div class="pn" style="background:{RED}">{page}</div>'


def frame(page: int, section: str, label: str) -> str:
    name, colour = SECTIONS[section]
    return (f'<div class="run"><span class="sec"><span class="sq" style="background:{colour}"></span>{e(name)}</span>'
            f'<span>News Edition · Monthly E-Magazine · {e(label)}</span></div>'
            f'<div class="foot"><span><b>NEWS EDITION</b> · Real News. Deeper Insight.</span>{ns(page)}</div>')


def para_html(body: list, colour: str) -> str:
    out, first = [], True
    for b in body:
        if isinstance(b, dict) and 'h' in b:
            out.append(f'<h3 style="color:{colour}">{e(b["h"])}</h3>')
        elif isinstance(b, dict) and 'ul' in b:
            out.append('<ul>' + ''.join(f'<li>{e(x)}</li>' for x in b['ul']) + '</ul>')
        else:
            if first and b:
                out.append(f'<p class="first"><span class="dc" style="color:{colour}">{e(b[0])}</span>{e(b[1:])}</p>')
            else:
                out.append(f'<p>{e(b)}</p>')
            first = False
    return ''.join(out)


def story_html(s: dict, page: int, label: str, photos: dict, photo_dir: Path, body: list, size: float, hero: float = 88) -> str:
    sec = s.get('section', 'india')
    colour = SECTIONS[sec][1]
    ph = photos.get(s.get('photo') or '')
    img_path = (photo_dir / Path(ph['path']).name) if ph else None
    portrait = bool(ph and ph['height'] >= ph['width'] * 0.95)
    head = (f'<div class="kicker" style="color:{colour}">{e(s["kicker"])}</div><h1>{e(s["headline"])}</h1>'
            f'<div class="stand">{e(s["standfirst"])}</div>')
    cap = f'<div class="cap"><b style="color:{colour}">FILE PHOTO</b>{e(s.get("caption", "").replace(" File photo.", ""))}</div>' if ph else ''
    if ph and portrait:
        top = (f'<div class="top2"><div class="txt">{head}</div><div class="por"><img src="{img_path.as_uri()}">{cap}</div></div>')
    elif ph:
        focus = f' style="object-position:{e(s["focus"])}"' if s.get('focus') else ''
        top = f'<img class="hero"{focus} src="{img_path.as_uri()}">{cap}{head}'
    else:
        top = head
    extras = ''
    if s.get('quote'):
        q = s['quote']
        extras += f'<div class="quote" style="border-color:{colour}">“{e(q["text"])}”<span>{e(q["by"])}</span></div>'
    if s.get('chart'):
        c = s['chart']
        mx = max(v for _, v in c['bars'])
        bars = ''.join(f'<div class="bar"><span class="l">{e(k)}</span><span class="b" style="width:{max(2, 62 * v / mx):.1f}mm;'
                       f'background:{colour}"></span><span class="n">{v:,}</span></div>' for k, v in c['bars'])
        extras += f'<div class="chart"><div class="t" style="color:{colour}">{e(c["title"])}</div>{bars}</div>'
    if s.get('factbox'):
        f = s['factbox']
        rows = ''.join(f'<tr><td>{e(a)}</td><td class="v">{e(b)}</td></tr>' for a, b in f['rows'])
        extras += f'<div class="fact"><div class="t" style="color:{colour}">{e(f["title"])}</div><table>{rows}</table></div>'
    css = f'<style>.body{{font-size:{size}pt}} .hero{{height:{hero}mm}} .top2 .por img{{height:{min(hero * 0.95, 118):.0f}mm}}</style>'
    extras_html = f'<div class="extras">{extras}</div>' if extras else ''
    return f'{css}{frame(page, sec, label)}{top}<div class="body">{para_html(body, colour)}</div>{extras_html}'


def doc(body_html: str, fc: FontConfiguration):
    page = f'<!doctype html><html lang="en"><head><meta charset="utf-8"></head><body>{body_html}</body></html>'
    return HTML(string=page, base_url=str(HERE)).render(stylesheets=[CSS(string=fonts_css() + BASE_CSS, font_config=fc)], font_config=fc)


# Body type sizes (pt), largest first, and picture heights (mm) tried for each. The fitter takes the largest type at which the
# story fills most of the page without running over, growing the picture to use the space a short story leaves.
SIZES = (10.4, 10.0, 9.6, 9.3, 9.0, 8.7)
HEROES = (150, 138, 126, 114, 104, 94, 86, 78, 70)
PAGE_BOTTOM_PX = (303 - 21) * 96 / 25.4  # bottom of the text area


def content_bottom(d) -> float:
    """Lowest edge of the page's flowing text and pictures (the fixed header and footer left out), in CSS px."""
    low = 0.0

    def walk(box):
        nonlocal low
        if box.style['position'] == 'fixed':
            return
        if isinstance(box, (boxes.LineBox, boxes.ReplacedBox)):
            low = max(low, box.position_y + box.margin_height())
        for child in getattr(box, 'children', []) or []:
            walk(child)

    walk(d.pages[0]._page_box)
    return low


def fit_story(s: dict, page: int, label: str, photos: dict, photo_dir: Path, fc) -> tuple:
    body = list(s['body'])
    has_photo = bool(photos.get(s.get('photo') or ''))
    heroes = HEROES if has_photo else (0,)
    sizes = SIZES if has_photo else (11.8, 11.4, 11.0) + SIZES
    while True:
        best = None
        for size in sizes:
            for hero in heroes:
                d = doc(story_html(s, page, label, photos, photo_dir, body, size, hero), fc)
                if len(d.pages) != 1:
                    continue
                fill = content_bottom(d) / PAGE_BOTTOM_PX
                if best is None or fill > best[0] + 0.02:
                    best = (fill, d, size)
                break  # the tallest picture that fits at this size
            if best and best[0] >= 0.9:
                break
        if best:
            return best[1], best[2], len(s['body']) - len(body)
        # Drop the last paragraph (and a heading left dangling before it), then try again.
        body.pop()
        while body and isinstance(body[-1], dict):
            body.pop()
        if len(body) < 2:
            raise RuntimeError(f'story {s["id"]} cannot fit on one page')


# ─── Front and back matter ───────────────────────────────────────────────────

def contents_html(issue: dict, pages: dict, label: str) -> str:
    groups: dict[str, list] = {}
    for s in issue['stories']:
        groups.setdefault(s['section'], []).append(s)
    items = ''
    for sec, ss in groups.items():
        name, colour = SECTIONS[sec]
        items += f'<div class="cg"><div class="sectitle" style="color:{colour}">{e(name)}</div>'
        for s in ss:
            items += f'<div class="ci"><span class="cn">{pages[s["id"]]}</span><span>{e(s.get("toc") or s["headline"])}</span></div>'
        items += '</div>'
    items += (f'<div class="cg"><div class="sectitle" style="color:{NAVY}">Extras</div>'
              f'<div class="ci"><span class="cn">36</span><span>Quotes of the month</span></div>'
              f'<div class="ci"><span class="cn">37</span><span>Test yourself: the {e(issue["label"].split()[0])} quiz</span></div>'
              f'<div class="ci"><span class="cn">38</span><span>{e(issue["next_label"])} watch, stop press and notes</span></div>'
              f'<div class="ci"><span class="cn">39</span><span>Photo credits and about News Edition</span></div></div>')
    note = ''.join(f'<p>{e(p)}</p>' for p in issue['editors_note'])
    about = [('Title', 'News Edition'), ('Format', 'Monthly E-Magazine'), ('Volume', f'{issue["volume"]} · Issue {issue["issue_no"]:02d}'),
             ('Period covered', issue['period']), ('Pages', str(PAGES)), ('Web', 'www.newsedition.in')]
    about_rows = ''.join(f'<tr><td>{e(a)}</td><td class="v">{e(b)}</td></tr>' for a, b in about)
    css = """<style>
    .cols { display: flex; gap: 9mm; } .cl { flex: 1.15; } .cr { flex: 1; }
    .cg { margin-bottom: 2.2mm; } .ci { display: flex; gap: 2.4mm; font: 400 7.3pt/1.25 'Open Sans'; padding: .55mm 0; border-bottom: .3pt solid #e1e5ec; }
    .cn { width: 7mm; font-weight: 700; color: #0b2a55; flex: none; }
    .note { font: 400 9.6pt/1.5 'Lora'; } .note p { margin: 0 0 3mm; }
    .sign { font: 700 7.4pt 'Open Sans'; letter-spacing: .16em; color: #0b2a55; margin-bottom: 6mm; }
    </style>"""
    return (f'{css}{frame(2, "issue", label)}<div class="sectitle" style="color:{RED}">News Edition · {e(label)}</div>'
            f'<h2 class="big">In this issue</h2><div class="cols"><div class="cl">{items}</div>'
            f'<div class="cr"><div class="sectitle" style="color:{RED}">Editor’s note</div><div class="note">{note}</div>'
            f'<div class="sign">— THE EDITORS</div><div class="fact"><div class="t" style="color:{RED}">About this issue</div>'
            f'<table>{about_rows}</table></div></div></div>')


BEAT_COL = {'up': SECTIONS['up'][1], 'india': SECTIONS['india'][1], 'world': SECTIONS['world'][1], 'economy': SECTIONS['economy'][1],
            'sport': SECTIONS['sport'][1], 'technology': SECTIONS['technology'][1], 'culture': SECTIONS['culture'][1]}


def glance_html(issue: dict, label: str) -> str:
    y, m = map(int, issue['month'].split('-'))
    days = {}
    for g in issue['glance']:
        days.setdefault(g['day'], []).append(g['beat'])
    cal = calendar.Calendar(firstweekday=0).monthdayscalendar(y, m)
    head = ''.join(f'<th>{d}</th>' for d in ('MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT', 'SUN'))
    rows = ''
    for wk in cal:
        rows += '<tr>' + ''.join(
            ('<td></td>' if d == 0 else f'<td><span class="dn">{d}</span><span class="dots">'
             + ''.join(f'<i style="background:{BEAT_COL[b]}"></i>' for b in days.get(d, [])) + '</span></td>') for d in wk) + '</tr>'
    used = []
    for g in issue['glance']:
        if g['beat'] not in used:
            used.append(g['beat'])
    legend = ''.join(f'<span><i style="background:{BEAT_COL[b]}"></i>{e(SECTIONS[b][0])}</span>' for b in used)
    items = ''.join(f'<div class="gi"><span class="gd" style="color:{BEAT_COL[g["beat"]]}">{e(g["date"])}</span><span>{e(g["text"])}</span></div>'
                    for g in issue['glance'])
    css = """<style>
    .legend { display: flex; gap: 5mm; font: 600 7.4pt 'Open Sans'; margin-bottom: 3mm; } .legend i, .dots i { display: inline-block; width: 2.6mm; height: 2.6mm; border-radius: 50%; margin-right: 1.2mm; }
    table.cal { width: 100%; border-collapse: collapse; table-layout: fixed; margin-bottom: 6mm; }
    .cal th { font: 700 6.6pt 'Open Sans'; letter-spacing: .14em; color: #6b7686; padding: 1.4mm 0; text-align: left; }
    .cal td { height: 15mm; border: .3pt solid #dfe4eb; vertical-align: top; padding: 1.4mm; }
    .dn { font: 700 8.6pt 'Open Sans'; color: #0b2a55; display: block; } .dots { display: block; margin-top: 1.6mm; }
    .glist { columns: 2; column-gap: 8mm; } .gi { display: flex; gap: 3mm; font: 400 8.2pt/1.35 'Open Sans'; padding: 1.4mm 0; border-bottom: .3pt solid #e1e5ec; break-inside: avoid; }
    .gd { width: 17mm; flex: none; font-weight: 700; }
    </style>"""
    return (f'{css}{frame(3, "issue", label)}<div class="sectitle" style="color:{RED}">Chronicle</div><h2 class="big">The month at a glance</h2>'
            f'<div class="sub">Thirty-one days, in brief. Each dot marks a day with a story in this issue.</div>'
            f'<div class="legend">{legend}</div><table class="cal"><tr>{head}</tr>{rows}</table><div class="glist">{items}</div>')


def numbers_html(issue: dict, label: str) -> str:
    tiles = ''.join(f'<div class="tile"><div class="tv" style="color:{BEAT_COL[n["beat"]]}">{e(n["value"])}</div>'
                    f'<div class="tl">{e(n["label"])}</div><div class="tb" style="color:{BEAT_COL[n["beat"]]}">{e(SECTIONS[n["beat"]][0])}</div></div>'
                    for n in issue['numbers'])
    css = """<style>
    .grid { display: flex; flex-wrap: wrap; gap: 5mm; } .tile { width: 58.6mm; height: 52mm; background: #f2f5f9; border-radius: 1.4mm; padding: 4.6mm; position: relative; }
    .tv { font: 700 22pt/1.05 'Lora'; margin-bottom: 2.6mm; } .tl { font: 400 8.4pt/1.38 'Open Sans'; color: #2a3446; }
    .tb { position: absolute; bottom: 4mm; left: 4.6mm; font: 700 6.4pt 'Open Sans'; letter-spacing: .16em; text-transform: uppercase; }
    </style>"""
    return (f'{css}{frame(4, "issue", label)}<div class="sectitle" style="color:{RED}">By the numbers</div><h2 class="big">The month in twelve numbers</h2>'
            f'<div class="sub">Figures that defined {e(label)} — each is explained in the pages that follow.</div><div class="grid">{tiles}</div>')


def quotes_html(issue: dict, label: str, photos: dict, photo_dir: Path) -> str:
    cards = ''
    for q in issue['quotes']:
        ph = photos.get(q.get('photo') or '')
        img = (f'<img src="{(photo_dir / Path(ph["path"]).name).as_uri()}">' if ph else
               f'<div class="ini">{e("".join(w[0] for w in q["by"].split()[:2]))}</div>')
        cards += (f'<div class="qc"><div class="qm">“</div><div class="qt">{e(q["text"])}</div><div class="qb">{img}'
                  f'<div><b>{e(q["by"])}</b><br>{e(q["role"])}</div></div></div>')
    css = """<style>
    .qg { display: flex; flex-wrap: wrap; gap: 4.4mm; } .qc { width: 90.8mm; height: 49mm; background: #f2f5f9; border-radius: 1.4mm; padding: 4.4mm 5mm; position: relative; }
    .qm { font: 700 34pt/0.8 'Lora'; color: #d71f2b; height: 7mm; } .qt { font: italic 600 11pt/1.36 'Lora'; color: #0b2a55; }
    .qb { position: absolute; left: 5mm; right: 5mm; bottom: 4mm; display: flex; gap: 3mm; align-items: center; font: 400 7.4pt/1.35 'Open Sans'; color: #4a5568; }
    .qb b { color: #0b2a55; font-weight: 700; } .qb img, .ini { width: 11mm; height: 11mm; border-radius: 50%; object-fit: cover; object-position: 50% 20%; flex: none; }
    .ini { background: #0b2a55; color: #fff; font: 700 8pt 'Open Sans'; display: flex; align-items: center; justify-content: center; }
    </style>"""
    return (f'{css}{frame(36, "extras", label)}<div class="sectitle" style="color:{RED}">In their words</div><h2 class="big">Quotes of the month</h2>'
            f'<div class="sub">What leaders and experts said in {e(label)}, on the record.</div><div class="qg">{cards}</div>')


def quiz_html(issue: dict, label: str, pages: dict) -> str:
    qs = ''.join(f'<div class="qq"><span class="qn">{i}</span><span>{e(q["q"])}</span></div>' for i, q in enumerate(issue['quiz'], 1))
    ans = ' · '.join(f'<b>{i}</b> {e(q["a"])} (p. {pages.get(q.get("ref"), "")})' for i, q in enumerate(issue['quiz'], 1))
    css = """<style>
    .qq { display: flex; gap: 4mm; font: 400 11pt/1.4 'Lora'; padding: 3.6mm 0; border-bottom: .4pt solid #dfe4eb; }
    .qn { width: 9mm; height: 9mm; border-radius: 50%; background: #0b2a55; color: #fff; font: 700 9pt 'Open Sans'; display: flex; align-items: center; justify-content: center; flex: none; }
    .ans { margin-top: 9mm; padding: 4mm 5mm; background: #f2f5f9; border-radius: 1.4mm; font: 400 8pt/1.6 'Open Sans'; color: #2a3446; }
    .ans b { color: #d71f2b; }
    </style>"""
    month = issue['label'].split()[0]
    return (f'{css}{frame(37, "extras", label)}<div class="sectitle" style="color:{RED}">Test yourself</div><h2 class="big">The {e(month)} quiz</h2>'
            f'<div class="sub">Ten questions, every answer is somewhere in this issue.</div>{qs}'
            f'<div class="ans"><div class="sectitle" style="color:{RED}">Answers</div>{ans}</div>')


def watch_html(issue: dict, label: str, pages: dict) -> str:
    rows = ''.join(f'<tr><td class="wd">{e(w["date"])}</td><td>{e(w["text"])}</td></tr>' for w in issue['watch'])
    stop = re.sub(r'\{page:(\w+)\}', lambda m: f'page {pages.get(m.group(1), "")}', issue.get('stop_press', ''))
    css = """<style>
    table.w { width: 100%; border-collapse: collapse; font: 400 9pt/1.4 'Open Sans'; margin-bottom: 8mm; }
    .w td { padding: 3mm 0; border-bottom: .4pt solid #dfe4eb; vertical-align: top; } .wd { width: 32mm; font-weight: 700; color: #0b2a55; }
    .boxes { display: flex; gap: 6mm; } .bx { flex: 1; background: #f2f5f9; padding: 4mm 5mm; font: 400 8.4pt/1.5 'Open Sans'; border-left: 1.2mm solid; }
    </style>"""
    return (f'{css}{frame(38, "extras", label)}<div class="sectitle" style="color:{RED}">Looking ahead</div>'
            f'<h2 class="big">{e(issue["next_label"])} watch</h2><div class="sub">Dates to mark, drawn from the stories in this issue.</div>'
            f'<table class="w">{rows}</table><div class="boxes"><div class="bx" style="border-color:{RED}"><div class="sectitle" style="color:{RED}">Stop press</div>{e(stop)}</div>'
            f'<div class="bx" style="border-color:{NAVY}"><div class="sectitle" style="color:{NAVY}">Notes on this issue</div>{e(issue["notes"])}</div></div>')


def credits_html(issue: dict, label: str, photos: dict, pages: dict) -> str:
    where: dict[str, list] = {}
    for s in issue['stories']:
        if s.get('photo') in photos:
            where.setdefault(s['photo'], []).append(str(pages[s['id']]))
    for q in issue['quotes']:
        if q.get('photo') in photos:
            where.setdefault(q['photo'], []).append('36')
    rows = ''
    for pid, pg in sorted(where.items(), key=lambda kv: int(kv[1][0])):
        ph = photos[pid]
        name = ph['file'].replace('File:', '')
        link = ph['page'].replace('https://', '')
        rows += (f'<div class="ce"><b>p. {e(", ".join(dict.fromkeys(pg)))}</b> {e(name)} — {e(ph["author"])}. '
                 f'{e(ph["licence"])}. {e(link)}</div>')
    css = """<style>
    .crs { columns: 2; column-gap: 6mm; font: 400 5.9pt/1.32 'Open Sans'; color: #3a4558; }
    .ce { break-inside: avoid; padding: .8mm 0; border-bottom: .3pt solid #e4e8ee; overflow-wrap: anywhere; } .ce b { color: #0b2a55; }
    .imprint { margin-top: 5mm; display: flex; gap: 6mm; font: 400 8pt/1.5 'Open Sans'; } .imprint > div { flex: 1; background: #f2f5f9; padding: 4mm 5mm; border-radius: 1.4mm; }
    </style>"""
    return (f'{css}{frame(39, "extras", label)}<div class="sectitle" style="color:{RED}">Credits</div><h2 class="big">Photo credits</h2>'
            f'<div class="sub">Every photograph inside this issue is a real photograph from Wikimedia Commons, used under the free licence shown.</div>'
            f'<div class="crs">{rows}</div><div class="imprint"><div><div class="sectitle" style="color:{RED}">About News Edition</div>'
            f'News Edition is an independent digital news platform covering India and the world — politics, the economy, sport and technology — '
            f'with verified reporting and context. Read the latest at www.newsedition.in.</div>'
            f'<div><div class="sectitle" style="color:{NAVY}">This edition</div>News Edition Monthly E-Magazine, {e(issue["volume"])}, '
            f'Issue {issue["issue_no"]:02d}, {e(label)}. Cover and back-cover artwork: News Edition. Licensed photographs may be reused '
            f'only under their own licences.</div></div>')


def full_image(path: Path, fc):
    return doc(f'<img class="full" src="{path.as_uri()}">', fc)


def render(issue_path: Path, photo_dir: Path, out_dir: Path) -> Path:
    from covers import make_covers
    # Every picture goes into the HTML as a file:// address, which needs an absolute path: the workflow passes "out" (1 Jan 2027
    # run failed with "relative path can't be expressed as a file URI").
    issue_path, photo_dir, out_dir = issue_path.resolve(), photo_dir.resolve(), out_dir.resolve()
    issue = json.loads(issue_path.read_text())
    label = issue['label']
    photos = json.loads((photo_dir / 'photos.json').read_text()) if (photo_dir / 'photos.json').exists() else {}
    stories = issue['stories'][:STORY_SLOTS]
    if len(stories) < STORY_SLOTS:
        raise RuntimeError(f'issue has {len(stories)} stories, needs {STORY_SLOTS}')
    pages = {s['id']: STORY_FIRST + i for i, s in enumerate(stories)}
    fc = FontConfiguration()
    out_dir.mkdir(parents=True, exist_ok=True)
    cover, back = make_covers(label, out_dir / 'covers', issue.get('volume', 'Vol. 01'))
    docs = [full_image(cover, fc), doc(contents_html(issue, pages, label), fc), doc(glance_html(issue, label), fc), doc(numbers_html(issue, label), fc)]
    report = []
    for s in stories:
        d, size, dropped = fit_story(s, pages[s['id']], label, photos, photo_dir, fc)
        report.append({'page': pages[s['id']], 'id': s['id'], 'size': size, 'dropped_paragraphs': dropped, 'photo': s.get('photo') in photos})
        docs.append(d)
    docs += [doc(quotes_html(issue, label, photos, photo_dir), fc), doc(quiz_html(issue, label, pages), fc), doc(watch_html(issue, label, pages), fc),
             doc(credits_html(issue, label, photos, pages), fc), full_image(back, fc)]
    import os
    for i, d in enumerate(docs, 1):
        if len(d.pages) != 1:
            if not os.environ.get('MAGAZINE_DRAFT'):
                raise RuntimeError(f'page {i} ran to {len(d.pages)} pages')
            print(f'[magazine] DRAFT: page {i} ran to {len(d.pages)} pages, keeping the first')
            d.pages[:] = d.pages[:1]
    all_pages = [p for d in docs for p in d.pages]
    assert len(all_pages) == PAGES, len(all_pages)
    y, m = issue['month'].split('-')
    name = f'newsedition-magazine-{calendar.month_name[int(m)].lower()}-{y}.pdf'
    pdf = out_dir / name
    docs[0].copy(all_pages).write_pdf(pdf, metadata={'title': f'News Edition — Monthly E-Magazine, {label} ({issue["volume"]})'},
                                      pdf_variant=None)
    (out_dir / 'fit-report.json').write_text(json.dumps(report, indent=1))
    print(f'[magazine] {pdf} ({pdf.stat().st_size / 1e6:.1f} MB, {len(all_pages)} pages)')
    return pdf


if __name__ == '__main__':
    sys.path.insert(0, str(HERE))
    render(Path(sys.argv[1]), Path(sys.argv[2]), Path(sys.argv[3]))
