#!/usr/bin/env python3
"""A number card over a framed part of a news package (Haryana politics stories filmed in one scene; 1 Jan 2027: the quality check
refused CM Saini's panchayat story because the same press conference ran for 40 seconds).

card_over(framed.mp4, items, captions, out.mp4): while the narrator says them, the figures stand big over the darkened clip, each
coming in when it is spoken, with a bar that grows to its share when all have the same unit. The figure itself never counts up: a
still of the video must not show a number the source does not have. items: [{"label", "value"}],
at most three, already checked against the source (src/lib/reel/haryanaPlan.ts). Plain text and bars: no AI picture.
"""
import os
import re
import subprocess
import sys

from PIL import Image, ImageDraw

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, '..', 'package'))
from render4 import F, tw, RED, GOLD, NAVY, WHITE  # noqa: E402

W, TOP, BOTTOM = 1080, 440, 1480  # between the red line under the headline and the captions
GROW_S = 0.8
FPS = 30
DIGITS = str.maketrans('०१२३४५६७८९', '0123456789')


def read_value(value):
    """'₹903.94 करोड़' -> ('₹', 903.94, 2, 'करोड़'); None when it does not start with a number."""
    m = re.match(r'^\s*(₹\s?)?(\d[\d,]*)(\.\d+)?\s*(.*)$', str(value or '').translate(DIGITS))
    if not m:
        return None
    dec = len(m.group(3) or '.') - 1
    return (m.group(1) or '').strip(), float(m.group(2).replace(',', '') + (m.group(3) or '')), dec, m.group(4).strip()


def grouped(n, dec):
    """1480.26 -> '1,480.26', 1234567 -> '12,34,567' (Indian grouping)."""
    whole, _, rest = f'{n:.{dec}f}'.partition('.')
    head, tail = whole[:-3], whole[-3:]
    parts = []
    while head:
        parts.insert(0, head[-2:])
        head = head[:-2]
    return ','.join(parts + [tail]) + (f'.{rest}' if rest else '')


def spoken_at(items, captions, start, end):
    """When each figure is said: the caption piece that holds it (exact or rounded), in order; the others are spread out evenly."""
    at, after = [], start
    for k, it in enumerate(items):
        v = read_value(it['value'])
        forms = {str(int(v[1])), str(int(v[1] + 0.5))} if v else set()
        hit = next((c['start'] for c in captions if c['start'] >= after - 0.01 and forms & set(re.findall(r'\d+', c['text'].translate(DIGITS).replace(',', '')))), None)
        t = hit if hit is not None else after + (end - after) * (0.15 if k == 0 else 0.5) / max(1, len(items) - k)
        at.append(round(max(start, min(t, end)), 2))
        after = at[-1]
    return at


def row(d, box, item, v, grow, share):
    x0, y0, x1, y1 = box
    label = F('n9', 56)
    d.text((x0, y0), item['label'], font=label, fill=WHITE + (int(255 * grow),))
    shown = f'{v[0]}{grouped(v[1], v[2])}' if v else item['value']
    unit = v[3] if v else ''
    size = 200 if y1 - y0 > 380 else 150
    while size > 60 and tw(shown, F('h', size)) + (tw(unit, F('h', size * 0.55)) + 24 if unit else 0) > x1 - x0:
        size -= 8
    f = F('h', size)
    base = y0 + 70 + int(size * 0.92)
    d.text((x0, base), shown, font=f, fill=GOLD + (int(255 * min(1, grow * 2)),), anchor='ls', stroke_width=2, stroke_fill=(0, 0, 0))
    if unit:
        d.text((x0 + tw(shown, f) + 24, base), unit, font=F('h', size * 0.55), fill=WHITE + (int(255 * grow),), anchor='ls')
    if share is not None:
        d.rounded_rectangle((x0, base + 30, x1, base + 50), radius=10, fill=(70, 78, 98, 255))
        d.rounded_rectangle((x0, base + 30, x0 + max(20, (x1 - x0) * share * grow), base + 50), radius=10, fill=RED + (255,))


def picture(items, values, t, at):
    """The card at time t, transparent where the clip shows through."""
    img = Image.new('RGBA', (W, BOTTOM - TOP), NAVY + (178,))
    d = ImageDraw.Draw(img)
    same = all(values) and len({v[3] for v in values}) == 1 and len(items) > 1
    most = max((v[1] for v in values if v), default=1) or 1
    high = (BOTTOM - TOP - 90) // len(items)
    d.rectangle((0, BOTTOM - TOP - 5, W, BOTTOM - TOP), fill=RED + (255,))
    for k, it in enumerate(items):
        if t < at[k]:
            continue
        g = min(1.0, (t - at[k]) / GROW_S)
        g = 1 - (1 - g) ** 3
        y = 60 + k * high
        row(d, (80, y, W - 80, y + high), it, values[k], max(0.02, g), values[k][1] / most if same else None)
    return img


def card_over(src, items, captions, out, total, hold=0.0):
    """Writes src with the card on it from just before the first figure to the end; hold = not before this second (the hook)."""
    values = [read_value(it['value']) for it in items]
    first = max(hold, 0.0)
    at = spoken_at(items, captions, first, max(first, total - 0.8))
    start = max(first, at[0] - 0.4)
    n = int(round((total - start) * FPS))
    chain = (f"[0:v]split[a][b];[b]crop={W}:{BOTTOM - TOP}:0:{TOP},boxblur=14:2[soft];[a][soft]overlay=0:{TOP}:enable='gte(t,{start:.3f})'[bg];"
             f"[1:v]setpts=PTS+{start:.3f}/TB[card];[bg][card]overlay=0:{TOP}:eof_action=pass,format=yuv420p[v]")
    p = subprocess.Popen(['ffmpeg', '-y', '-v', 'error', '-i', src, '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', f'{W}x{BOTTOM - TOP}', '-r', str(FPS), '-i', '-',
                          '-filter_complex', chain, '-map', '[v]', '-map', '0:a', '-c:v', 'libx264', '-preset', 'medium', '-crf', '18', '-r', str(FPS), '-c:a', 'copy', out], stdin=subprocess.PIPE)
    last, still = None, None
    for i in range(n):
        t = start + i / FPS
        state = tuple(min(1.0, max(-0.01, (t - a) / GROW_S)) for a in at)
        if state != last:
            still, last = picture(items, values, t, at).tobytes(), state
        p.stdin.write(still)
    p.stdin.close()
    if p.wait():
        raise SystemExit('the number card was not drawn')
    return {'start': round(start, 2), 'at': at}
