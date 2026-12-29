"""
Test helper (not part of the monthly run): for each slot in a spec, list the best licensed Commons candidates with full titles
and save one contact sheet per slot, so a person can look at the photos before pinning one with "file".

  python explore.py spec.json out-dir
"""
from __future__ import annotations

import io
import json
import re
import sys
import urllib.request
from pathlib import Path

from PIL import Image, ImageDraw

sys.path.insert(0, str(Path(__file__).parent))
import photos as P  # noqa: E402


def thumb(url: str) -> Image.Image | None:
    try:
        req = urllib.request.Request(url, headers={'User-Agent': P.UA})
        with urllib.request.urlopen(req, timeout=60) as r:
            im = Image.open(io.BytesIO(r.read())).convert('RGB')
        im.thumbnail((420, 300))
        return im
    except Exception:  # noqa: BLE001
        return None


def explore(slot: dict, out: Path) -> list[dict]:
    landscape = slot.get('landscape', True)
    min_w = slot.get('min_width', 1400 if landscape else 450)
    must = re.compile(slot['must'], re.I) if slot.get('must') else None
    titles: list[tuple[str, str]] = []
    if slot.get('person'):
        f = P.person_file(slot['person'])
        if f:
            titles.append(('person', f))
    for c in slot.get('categories', []):
        titles += [('category', t) for t in P._candidates_category(c if c.startswith('Category:') else 'Category:' + c)]
    for q in slot.get('search', []):
        titles += [('search', t) for t in P._candidates_search(q)]
    seen, how = [], {}
    for h, t in titles:
        if t not in how:
            how[t] = h
            seen.append(t)
    ranked = []
    for p in P._info_for(seen):
        ok, score = P._usable(p, min_w, landscape)
        if not ok or (must and not must.search(P._text(p))):
            continue
        ranked.append((score, p))
    ranked.sort(key=lambda t: -t[0])
    rows = []
    sheet = Image.new('RGB', (4 * 430, 3 * 330), 'white')
    d = ImageDraw.Draw(sheet)
    for i, (score, p) in enumerate(ranked[:12]):
        ii = p['imageinfo'][0]
        im = thumb(ii.get('thumburl') or ii['url'])
        if im:
            x, y = (i % 4) * 430, (i // 4) * 330
            sheet.paste(im, (x + 5, y + 5))
            d.rectangle((x + 5, y + 5, x + 45, y + 35), fill='black')
            d.text((x + 12, y + 10), str(i), fill='white')
        rows.append({'i': i, 'title': p['title'], 'w': ii['width'], 'h': ii['height'], 'score': round(score, 1),
                     'licence': ii.get('extmetadata', {}).get('LicenseShortName', {}).get('value'), 'how': how.get(p['title'])})
    sheet.save(out / f'{slot["id"]}.jpg', quality=80)
    return rows


if __name__ == '__main__':
    spec = json.loads(Path(sys.argv[1]).read_text())
    out = Path(sys.argv[2])
    out.mkdir(parents=True, exist_ok=True)
    res = {}
    for s in spec:
        res[s['id']] = explore(s, out)
        print(s['id'], len(res[s['id']]))
    (out / 'explore.json').write_text(json.dumps(res, indent=1, ensure_ascii=False))
