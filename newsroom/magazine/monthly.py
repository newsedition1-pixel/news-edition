"""
The monthly run of the NewsEdition Magazine, started by `magazine.yml` on the 1st at about 8:15 AM IST:

  1 the site plans the 31 story pages from the month's published articles, most read first, UP first (/api/magazine/source)
  2 the site writes each page from its own articles and checks it (/api/magazine/write, step story), then the front and back
    matter from those pages only (step front)
  3 photos.py finds a real, licensed Commons photo for each page; render.py lays out the 40 pages and writes the PDF
  4 upload.mjs puts the PDF in the site's Blob store; /api/magazine/publish lists it on Admin > Magazine and mails the link

Every call to the site carries the run's GitHub OIDC token, so no secret is stored on GitHub. Usage:
  python monthly.py out-dir [YYYY-MM]
"""
from __future__ import annotations

import json
import os
import subprocess
import sys
import time
import urllib.parse
import urllib.request
from pathlib import Path

HERE = Path(__file__).parent
sys.path.insert(0, str(HERE))
SITE = os.environ.get('SITE_URL', 'https://newsedition.in').rstrip('/')


def oidc() -> str:
    base = os.environ['ACTIONS_ID_TOKEN_REQUEST_URL']
    url = f"{base}{'&' if '?' in base else '?'}audience={urllib.parse.quote('https://newsedition.in')}"
    req = urllib.request.Request(url, headers={'Authorization': f"bearer {os.environ['ACTIONS_ID_TOKEN_REQUEST_TOKEN']}"})
    with urllib.request.urlopen(req, timeout=30) as r:
        return json.loads(r.read())['value']


def site(path: str, body: dict | None = None, tries: int = 3) -> dict:
    for i in range(tries):
        try:
            data = json.dumps(body).encode() if body is not None else None
            req = urllib.request.Request(f'{SITE}{path}', data=data, method='POST' if data else 'GET',
                                         headers={'Authorization': f'Bearer {oidc()}', 'Content-Type': 'application/json'})
            with urllib.request.urlopen(req, timeout=310) as r:
                return json.loads(r.read())
        except urllib.error.HTTPError as e:  # noqa: PERF203
            msg = e.read().decode()[:300]
            if e.code < 500 or i == tries - 1:
                raise RuntimeError(f'{path} {e.code}: {msg}') from e
        except Exception:  # noqa: BLE001
            if i == tries - 1:
                raise
        time.sleep(10 * (i + 1))
    raise RuntimeError('unreachable')


def main() -> None:
    out = Path(sys.argv[1])
    month = sys.argv[2] if len(sys.argv) > 2 and sys.argv[2] else ''
    out.mkdir(parents=True, exist_ok=True)
    q = f'?month={month}' if month else ''
    if os.environ.get('MAGAZINE_FORCE') != '1':
        chk = site(f'/api/magazine/source{q}{"&" if q else "?"}check=1')
        if chk.get('published'):
            print(f"[magazine] {chk['month']} is already published, nothing to do")
            return
    ready = HERE / 'issues' / f'{month}.json' if month else None
    if not month:
        month = site('/api/magazine/source?check=1')['month']
        ready = HERE / 'issues' / f'{month}.json'
    if ready.exists():
        # An issue the owner has already seen and approved (the December 2026 test issue) is printed as it is.
        print(f'[magazine] {month}: using the approved issue file {ready.name}')
        issue = json.loads(ready.read_text())
        (out / 'issue.json').write_text(json.dumps(issue, ensure_ascii=False, indent=1))
        import photos
        found = photos.resolve_all(issue['photos'], out / 'photos')
        (out / 'photos' / 'photos.json').write_text(json.dumps(found, ensure_ascii=False, indent=1))
        finish(out, month)
        return
    plan = site(f'/api/magazine/source?month={month}')
    meta = plan['meta']
    print(f"[magazine] {meta['label']}: {len(plan['items'])} pages planned from {plan['candidates']} articles")

    stories, slots = [], []
    reserve = list(plan.get('reserve', []))
    for n, item in enumerate(plan['items']):
        page = f'p{n + 5:02d}'
        res = {}
        # A page the checks refuse is written once more, then from a spare article (same section first).
        for attempt in range(3):
            res = site('/api/magazine/write', {'month': month, 'step': 'story', 'page': page, 'cover': n == 0, 'item': item})
            for i in res.get('issues', []):
                print(f'[magazine] {page}: {i}')
            if res.get('story') or not (attempt == 0 or reserve):
                break
            if attempt == 1:
                spare = next((r for r in reserve if r['section'] == item['section']), reserve[0])
                reserve.remove(spare)
                item = spare
        if res.get('story'):
            st = res['story']
            if n == 0:
                st['kicker'] = 'Cover story · ' + st['kicker'].split('·')[-1].strip()
            stories.append(st)
            if res.get('photo'):
                slots.append(res['photo'])
    if len(stories) < 31:
        raise RuntimeError(f'only {len(stories)} of 31 pages passed the checks')
    front = site('/api/magazine/write', {'month': month, 'step': 'front', 'stories': stories})
    # Small round portraits for the quotes page: the person named in each quote.
    for i, qt in enumerate(front.get('quotes', [])):
        qt['photo'] = f'q{i}'
        slots.append({'id': f'q{i}', 'person': qt['by'], 'landscape': False, 'min_width': 400})
    issue = {**{k: meta[k] for k in ('month', 'label', 'volume', 'issue_no', 'period', 'next_label')}, **front, 'stories': stories,
             'photos': slots,
             'notes': 'Photographs in this issue are real file photographs used under free licences; they are not pictures of the '
                      'events described unless stated. Figures reflect information available at the time of writing; claims made '
                      'by politicians and officials are reported as their claims.'}
    (out / 'issue.json').write_text(json.dumps(issue, ensure_ascii=False, indent=1))

    import photos
    found = photos.resolve_all(slots, out / 'photos')
    (out / 'photos' / 'photos.json').write_text(json.dumps(found, ensure_ascii=False, indent=1))
    # A quote whose speaker has no licensed photo shows initials instead.
    for qt in issue.get('quotes', []):
        if qt.get('photo') not in found:
            qt.pop('photo', None)
    (out / 'issue.json').write_text(json.dumps(issue, ensure_ascii=False, indent=1))

    finish(out, month)


def finish(out: Path, month: str) -> None:
    import render
    pdf = render.render(out / 'issue.json', out / 'photos', out / 'dist')
    subprocess.run(['pdftoppm', '-r', '24', '-png', str(pdf), str(out / 'dist' / 'preview')], check=False)

    if os.environ.get('MAGAZINE_DRY') == '1':
        print('[magazine] dry run: not uploaded')
        return
    pathname = f'magazine/{month}/{pdf.name}'
    tok = site('/api/magazine/upload-token', {'pathname': pathname})['token']
    up = subprocess.run(['node', str(HERE / 'upload.mjs'), str(pdf), pathname], env={**os.environ, 'BLOB_TOKEN': tok},
                        capture_output=True, text=True, check=True)
    url = json.loads(up.stdout.strip().splitlines()[-1])['url']
    res = site('/api/magazine/publish', {'month': month, 'url': url, 'bytes': pdf.stat().st_size, 'pages': 40})
    print(f"[magazine] published {url} (mailed to {res.get('mailed', 0)})")


if __name__ == '__main__':
    main()
