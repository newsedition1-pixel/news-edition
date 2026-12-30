"""
Real, reuse-allowed photos for the monthly NewsEdition Magazine (owner 29 Dec 2026: "news se related jo picture lete ho vo best
honi chahiye like original"). Every picture is a photograph hosted on Wikimedia Commons whose licence allows reuse in print
(public domain, CC0, CC BY, CC BY-SA, GODL-India), found in one of three ways, most reliable first:

  person   the photo Wikidata lists as the person's own image (P18), as the statement cards do (pipeline/quotephoto.mjs)
  category a file in a named Commons category ("Category:Har Ki Pauri"), so the subject is the category's own subject
  search   a Commons search, kept only when every word of the subject is in the file's title or description

Nothing is generated or redrawn, nothing is taken from another outlet or social account, and files that look like logos, maps,
charts, drawings, posters or AI images are refused. A slot with no good photo gets none (the layout then runs without it).
Each choice keeps the author and licence for the credits page. Standard library + Pillow only.
"""
from __future__ import annotations

import io
import json
import re
import time
import urllib.parse
import urllib.request
from dataclasses import dataclass, asdict
from pathlib import Path

UA = 'NewsEditionMagazine/1.0 (https://newsedition.in/editorial-policy; newsedition1@gmail.com)'
API = 'https://commons.wikimedia.org/w/api.php'
WD = 'https://www.wikidata.org/w/api.php'

FREE_LICENCE = re.compile(r'^(public domain|pd\b.*|cc0.*|cc[- ]by(-sa)?[- ]\d(\.\d)?([- ][a-z]{2,5})?|godl[- ]india|attribution)$', re.I)
BAD_TITLE = re.compile(r'logo|\bmap\b|locator|flag of|coat of arms|emblem|seal of|diagram|chart|graph|screenshot|poster|banner|'
                       r'drawing|painting|illustration|sketch|cartoon|caricature|render|\bai\b|generated|midjourney|stable diffusion|'
                       r'dall-?e|signature|icon|\.svg|\.gif|\.tif', re.I)
BAD_CATEGORY = re.compile(r'ai-generated|artificial intelligence generated|computer-generated|digital art|deepfake|maps of|logos', re.I)


@dataclass
class Photo:
    slot: str
    file: str          # Commons file title, e.g. "File:Har ki Pauri.jpg"
    page: str          # https://commons.wikimedia.org/wiki/File:...
    author: str
    licence: str
    width: int
    height: int
    path: str          # local JPEG
    how: str           # person | category | search


def _get(url: str, params: dict, tries: int = 4) -> dict:
    q = urllib.parse.urlencode({**params, 'format': 'json', 'formatversion': 2})
    for i in range(tries):
        try:
            req = urllib.request.Request(f'{url}?{q}', headers={'User-Agent': UA})
            with urllib.request.urlopen(req, timeout=40) as r:
                return json.loads(r.read().decode('utf-8'))
        except Exception:  # noqa: BLE001 - network: retry, then give up quietly
            time.sleep(2 * (i + 1))
    return {}


def _strip(html: str | None) -> str:
    s = re.sub(r'<[^>]+>', '', html or '')
    s = re.sub(r'\s+', ' ', s).strip()
    return s[:120]


def _info_for(titles: list[str]) -> list[dict]:
    out: list[dict] = []
    for i in range(0, len(titles), 40):
        d = _get(API, {'action': 'query', 'titles': '|'.join(titles[i:i + 40]), 'prop': 'imageinfo|categories', 'cllimit': 'max',
                       'iiprop': 'url|size|mime|extmetadata', 'iiurlwidth': 2600, 'iiextmetadatafilter':
                       'LicenseShortName|Artist|Credit|ImageDescription|ObjectName|Categories|DateTimeOriginal|AttributionRequired'})
        out += d.get('query', {}).get('pages', [])
    return out


def _usable(p: dict, min_w: int, landscape: bool) -> tuple[bool, float]:
    ii = (p.get('imageinfo') or [{}])[0]
    meta = ii.get('extmetadata', {})
    title = p.get('title', '')
    if ii.get('mime') != 'image/jpeg' or BAD_TITLE.search(title):
        return False, 0
    lic = (meta.get('LicenseShortName', {}) or {}).get('value', '')
    if not FREE_LICENCE.match(lic.strip()):
        return False, 0
    cats = (meta.get('Categories', {}) or {}).get('value', '') + ' ' + ' '.join(c.get('title', '') for c in p.get('categories', []))
    if BAD_CATEGORY.search(cats):
        return False, 0
    w, h = ii.get('width', 0), ii.get('height', 0)
    if w < min_w or h < 500:
        return False, 0
    ratio = w / h
    if landscape and not (1.25 <= ratio <= 2.4):
        return False, 0
    score = min(w, 5000) / 1000
    if re.search(r'quality images|featured pictures|valued images|pictures of the (day|year)', cats, re.I):
        score += 3
    year = re.search(r'(20[0-2]\d)', (meta.get('DateTimeOriginal', {}) or {}).get('value', ''))
    if year and int(year.group(1)) >= 2015:
        score += 1
    if landscape and 1.4 <= ratio <= 1.9:
        score += 1
    return True, score


def _candidates_category(cat: str) -> list[str]:
    d = _get(API, {'action': 'query', 'list': 'categorymembers', 'cmtitle': cat, 'cmtype': 'file', 'cmlimit': 120})
    titles = [m['title'] for m in d.get('query', {}).get('categorymembers', [])]
    # A category often holds its best photos one level down ("Quality images of ..."): look into a few subcategories too.
    if len(titles) < 15:
        sub = _get(API, {'action': 'query', 'list': 'categorymembers', 'cmtitle': cat, 'cmtype': 'subcat', 'cmlimit': 8})
        for s in sub.get('query', {}).get('categorymembers', [])[:6]:
            d2 = _get(API, {'action': 'query', 'list': 'categorymembers', 'cmtitle': s['title'], 'cmtype': 'file', 'cmlimit': 40})
            titles += [m['title'] for m in d2.get('query', {}).get('categorymembers', [])]
    return titles


def _candidates_search(q: str) -> list[str]:
    d = _get(API, {'action': 'query', 'list': 'search', 'srsearch': f'{q} filetype:bitmap', 'srnamespace': 6, 'srlimit': 30})
    return [s['title'] for s in d.get('query', {}).get('search', [])]


def _text(p: dict) -> str:
    ii = (p.get('imageinfo') or [{}])[0]
    meta = ii.get('extmetadata', {})
    return ' '.join([p.get('title', ''), _strip((meta.get('ImageDescription', {}) or {}).get('value', '')) ,
                     (meta.get('ObjectName', {}) or {}).get('value', '')]).lower()


def _words_match(p: dict, q: str) -> bool:
    text = _text(p)
    return all(w in text for w in re.findall(r'[a-z0-9]{3,}', q.lower()))


def person_file(name: str) -> str | None:
    """The file Wikidata gives as the person's own image (P18), for a public figure only."""
    d = _get(WD, {'action': 'wbsearchentities', 'search': name, 'language': 'en', 'type': 'item', 'limit': 5})
    for hit in d.get('search', []):
        desc = (hit.get('description') or '').lower()
        if not re.search(r'politician|minister|leader|president|actor|actress|cricketer|player|shooter|footballer|chess|'
                         r'businessperson|economist|judge|official|singer|sportsperson|athlete|grandmaster|prime minister', desc):
            continue
        e = _get(WD, {'action': 'wbgetentities', 'ids': hit['id'], 'props': 'claims'})
        claims = e.get('entities', {}).get(hit['id'], {}).get('claims', {})
        for c in claims.get('P18', []):
            v = c.get('mainsnak', {}).get('datavalue', {}).get('value')
            if v:
                return 'File:' + v
    return None


def _download(url: str, dest: Path, max_w: int) -> tuple[int, int]:
    from PIL import Image  # Pillow
    req = urllib.request.Request(url, headers={'User-Agent': UA})
    for i in range(4):
        try:
            with urllib.request.urlopen(req, timeout=90) as r:
                data = r.read()
            break
        except Exception:  # noqa: BLE001
            time.sleep(3 * (i + 1))
    else:
        raise RuntimeError(f'download failed: {url}')
    im = Image.open(io.BytesIO(data))
    im = im.convert('RGB')
    if im.width > max_w:
        im = im.resize((max_w, round(im.height * max_w / im.width)), Image.LANCZOS)
    dest.parent.mkdir(parents=True, exist_ok=True)
    im.save(dest, 'JPEG', quality=90, optimize=True, progressive=True)
    return im.width, im.height


def resolve(slot: dict, out_dir: Path, used: set[str], log: dict | None = None) -> Photo | None:
    """slot = {id, file?, person?, categories?: [...], search?: [...], must?: regex, landscape?: bool, min_width?: int}

    `file` pins one Commons file (still checked for licence and size); `must` is a pattern the file's title or description
    has to match, so a category or search hit is about the subject and not just filed near it."""
    landscape = slot.get('landscape', True)
    min_w = slot.get('min_width', 1600 if landscape else 450)
    must = re.compile(slot['must'], re.I) if slot.get('must') else None
    tries: list[tuple[str, list[str], str | None]] = []
    if slot.get('file'):
        tries.append(('file', [slot['file']], None))
    if slot.get('person'):
        f = person_file(slot['person'])
        if f:
            tries.append(('person', [f], None))
    for c in slot.get('categories', []):
        tries.append(('category', _candidates_category(c if c.startswith('Category:') else 'Category:' + c), None))
    for q in slot.get('search', []):
        tries.append(('search', _candidates_search(q), q))
    for how, titles, q in tries:
        titles = [t for t in titles if t not in used]
        if not titles:
            continue
        ranked: list[tuple[float, dict]] = []
        for p in _info_for(titles):
            ok, score = _usable(p, min_w, landscape and how not in ('person', 'file'))
            if not ok or (q and not _words_match(p, q)) or (must and how not in ('person', 'file') and not must.search(_text(p))):
                continue
            ranked.append((score, p))
        ranked.sort(key=lambda t: -t[0])
        if log is not None:
            log.setdefault(slot['id'], []).extend(
                f"{how} {sc:.1f} {p['imageinfo'][0]['width']}x{p['imageinfo'][0]['height']} {p['title']}" for sc, p in ranked[:6])
        if not ranked:
            continue
        p = ranked[0][1]
        ii = p['imageinfo'][0]
        meta = ii.get('extmetadata', {})
        src = ii.get('thumburl') or ii['url']
        dest = out_dir / f"{slot['id']}.jpg"
        w, h = _download(src, dest, 2600)
        used.add(p['title'])
        author = _strip((meta.get('Artist', {}) or {}).get('value')) or _strip((meta.get('Credit', {}) or {}).get('value')) or 'Unknown author'
        return Photo(slot=slot['id'], file=p['title'], page=ii.get('descriptionurl', ''), author=author,
                     licence=(meta.get('LicenseShortName', {}) or {}).get('value', ''), width=w, height=h, path=str(dest), how=how)
    return None


def resolve_all(slots: list[dict], out_dir: Path, log: dict | None = None) -> dict[str, dict]:
    used: set[str] = set()
    found: dict[str, dict] = {}
    for s in slots:
        try:
            ph = resolve(s, out_dir, used, log)
        except Exception as e:  # noqa: BLE001 - one bad slot must not stop the issue
            print(f'[photos] {s["id"]}: error {e}')
            ph = None
        print(f'[photos] {s["id"]}: ' + (f'{ph.how} {ph.file} {ph.width}x{ph.height} {ph.licence}' if ph else 'none'))
        if ph:
            found[s['id']] = asdict(ph)
        time.sleep(0.3)
    return found


if __name__ == '__main__':
    import sys
    spec = json.loads(Path(sys.argv[1]).read_text())
    out = Path(sys.argv[2])
    log: dict = {}
    res = resolve_all(spec['photos'] if isinstance(spec, dict) else spec, out, log)
    (out / 'photos.json').write_text(json.dumps(res, indent=1, ensure_ascii=False))
    (out / 'candidates.json').write_text(json.dumps(log, indent=1, ensure_ascii=False))
