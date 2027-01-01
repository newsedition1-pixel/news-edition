#!/usr/bin/env python3
"""The UP bulletin's moving graphics, frame by frame (v5, 1 Jan 2027).

Sample 4 still read as slides: one layout for every story, small text in a mostly empty box, a flat squashed map, a point
staying 15 to 25 seconds, empty numbered cards and a black frame at each join. Now every part of the bulletin is a list of
SHOTS, and the shot changes every few seconds:
  sting    the story's own pictures large on the right, the number and headline sliding in over a map zooming to the district
  map      the map of Uttar Pradesh across the screen, zooming in on the district, the point in large type underneath
  big      the clip large on the right (reframed, see crop below), headline and the point in large type on the left
  studio   map, a card with the point, and the clip in its frame
  byte     the clip large while the speaker talks: the name and post in large type, then the speaker's own words
  points   a graphics story's point full screen, the map small in the corner
  title    the welcome: the map turning into view with the show's name
Text never fades over other text: each new point slides in on a solid panel. Nothing fades to black.

render_layer(path, dur, shots, ctx) writes the still-and-moving graphics under the clip as a video (qtrle, with alpha) at
LFPS frames a second; ians_bulletin.py lays the clip, the ticker and the sound over it.
"""
import math
import os
import subprocess

from PIL import Image, ImageDraw

from render4 import F, tw, RED, GOLD, NAVY, NAVY2, WHITE  # noqa: F401
import upmap

W, H = 1920, 1080
LFPS = 20
CARD = (7, 13, 30)
TK_Y = H - 72
# Where the clip goes: the framed window of the studio shot, and the large placement (full height, right side).
WIN = (1324, 30, 536, 952)
BIG = (1240, 0, 680, TK_Y - 14)
SOFT = (200, 212, 235)


def ease(x):
    x = max(0.0, min(1.0, x))
    return 1 - (1 - x) ** 3


# ---------------------------------------------------------------- text

def wrap(text, font, maxw):
    words, out, cur = (text or '').split(), [], ''
    for w in words:
        t = (cur + ' ' + w).strip()
        if cur and tw(t, font) > maxw:
            out.append(cur)
            cur = w
        else:
            cur = t
    if cur:
        out.append(cur)
    return out


def balanced(text, font, maxw, most):
    """Lines of about equal width (no single word left alone on the last line), or None if it does not fit in `most`."""
    words = (text or '').split()
    plain = wrap(text, font, maxw)
    if len(plain) > most:
        return None
    if len(plain) <= 1:
        return plain
    n = len(plain)
    best, best_score = plain, None

    def splits(i, k):
        if k == 1:
            yield [words[i:]]
            return
        for j in range(i + 1, len(words) - k + 2):
            for rest in splits(j, k - 1):
                yield [words[i:j]] + rest
    if len(words) > 18:
        return plain
    for parts in splits(0, n):
        lines = [' '.join(p) for p in parts]
        widths = [tw(x, font) for x in lines]
        if max(widths) > maxw:
            continue
        score = max(widths) - min(widths)
        if best_score is None or score < best_score:
            best, best_score = lines, score
    return best


def fit(text, sizes, maxw, most, kind='h'):
    text = ' '.join((text or '').split())
    for size in sizes:
        font = F(kind, size)
        got = balanced(text, font, maxw, most)
        if got:
            return font, got, int(size * 1.3)
    font = F(kind, sizes[-1])
    got = wrap(text, font, maxw)[:most]
    if got:
        got[-1] = got[-1].rstrip('.,') + '…'
    return font, got, int(sizes[-1] * 1.3)


def block(d, x, y, text, sizes, maxw, most, fill, t=1.0, dy=40):
    """Draws a text block sliding up into place (t from 0 to 1); returns the y under it."""
    font, lines, lh = fit(text, sizes, maxw, most)
    off = int((1 - ease(t * 4)) * dy)
    for k, ln in enumerate(lines):
        d.text((x, y + off + k * lh), ln, font=font, fill=fill)
    return y + lh * len(lines)


# ---------------------------------------------------------------- the map

class Map:
    """Uttar Pradesh as a raised slab, seen from above at a gentle angle (natural proportions), with the big cities named
    and a pin on the story's district. zoom 0..1 moves in on the pin."""

    CITIES = ['लखनऊ', 'कानपुर', 'वाराणसी', 'प्रयागराज', 'आगरा', 'गोरखपुर', 'मेरठ', 'बरेली']

    def __init__(self):
        ring = upmap._ring()
        lons = [p[0] for p in ring]
        lats = [p[1] for p in ring]
        self.lc, self.tc = (min(lons) + max(lons)) / 2, (min(lats) + max(lats)) / 2
        self.kx = math.cos(math.radians(27))
        self.S = 2.0 / ((max(lons) - min(lons)) * self.kx)
        self.pts = [self.to3(a, b) for a, b in ring]
        self.cities = [(n, self.to3(*upmap.DISTRICTS[n])) for n in self.CITIES if n in upmap.DISTRICTS]
        self.dots = [self.to3(a, b) for a, b in upmap._cities()]

    def to3(self, lon, lat):
        return ((lon - self.lc) * self.kx * self.S, (lat - self.tc) * self.S)

    def draw(self, img, box, t, place='', zoom=0.0, alpha=1.0, labels=True, intro=None, show_pin=True):
        x0, y0, x1, y1 = box
        bw, bh = x1 - x0, y1 - y0
        pin = upmap.locate(place) if place else None
        layer = Image.new('RGBA', (bw, bh), (0, 0, 0, 0))
        d = ImageDraw.Draw(layer)
        a = 1.0 if intro is None else ease(intro)
        pitch = 1.02 - 0.5 * (1 - a)
        yaw = -0.10 + 0.05 * math.sin(0.17 * t)
        D = 3.2 + 1.0 * (1 - a)
        cyw, syw, cp, sp = math.cos(yaw), math.sin(yaw), math.cos(pitch), math.sin(pitch)
        f = min(bw * 1.18, bh * 1.55)
        cx, cy = bw / 2, bh * 0.5

        def raw(X, Y, Z):
            x1_ = X * cyw - Z * syw
            z1 = X * syw + Z * cyw
            y2 = Y * cp + z1 * sp
            z2 = -Y * sp + z1 * cp + D
            return (f * x1_ / z2, -f * y2 / z2, z2)

        hgt = 0.09
        # zoom: scale about the pin and bring it toward the middle of the box
        if pin and zoom > 0:
            px, pz = self.to3(pin[0], pin[1])
            pr = raw(px, hgt, pz)
            k = 1 + 0.75 * ease(zoom)
            ox, oy = pr[0], pr[1]
            tx, ty = cx - ox * k, cy - oy * k
            tx = cx + (tx - cx) * 1.0
        else:
            k, tx, ty = 1.0, cx, cy

        def P(X, Y, Z):
            r = raw(X, Y, Z)
            if pin and zoom > 0:
                return (tx + r[0] * k, ty + r[1] * k, r[2])
            return (cx + r[0], cy + r[1], r[2])

        al = int(255 * alpha)
        top = [P(X, hgt, Z) for X, Z in self.pts]
        bot = [P(X, 0, Z) for X, Z in self.pts]
        n = len(self.pts)
        quads = []
        for i in range(n):
            j = (i + 1) % n
            ex, ez = self.pts[j][0] - self.pts[i][0], self.pts[j][1] - self.pts[i][1]
            L = math.hypot(ex, ez) or 1
            lg = 0.45 + 0.55 * max(0.0, (-(ez / L) * 0.4 + (ex / L) * 0.9))
            quads.append(((top[i][2] + top[j][2]) / 2, lg, (top[i][:2], top[j][:2], bot[j][:2], bot[i][:2])))
        quads.sort(key=lambda q: -q[0])
        for _, lg, q in quads:
            d.polygon(q, fill=(int(20 * lg + 10), int(52 * lg + 18), int(96 * lg + 30), al))
        tp = [p[:2] for p in top]
        d.polygon(tp, fill=(30, 74, 132, al))
        # a soft lighter band toward the north, so the slab reads as a surface, not a flat cut-out
        ys = [p[1] for p in tp]
        ymin, ymax = min(ys), max(ys)
        shade = Image.new('L', (bw, bh), 0)
        sd = ImageDraw.Draw(shade)
        for yy in range(int(max(0, ymin)), int(min(bh, ymax))):
            v = int(46 * (1 - (yy - ymin) / max(1, ymax - ymin)))
            sd.line((0, yy, bw, yy), fill=v)
        mask = Image.new('L', (bw, bh), 0)
        ImageDraw.Draw(mask).polygon(tp, fill=255)
        from PIL import ImageChops
        shade = ImageChops.multiply(shade, mask)
        layer.paste((120, 170, 235, al), (0, 0), shade)
        for X, Z in self.dots:
            q = P(X, hgt, Z)
            d.ellipse((q[0] - 2.5, q[1] - 2.5, q[0] + 2.5, q[1] + 2.5), fill=(170, 205, 255, int(110 * alpha)))
        d.line(tp + [tp[0]], fill=RED + (int(80 * alpha),), width=10)
        d.line(tp + [tp[0]], fill=(255, 125, 135, al), width=3)
        if labels:
            fc = F('h', max(18, int(min(bw, bh) * 0.032 * (1 + 0.3 * zoom))))
            for name, (X, Z) in self.cities:
                if pin and name == pin[2]:
                    continue
                q = P(X, hgt, Z)
                if 10 < q[0] < bw - 10 and 10 < q[1] < bh - 10:
                    d.ellipse((q[0] - 4, q[1] - 4, q[0] + 4, q[1] + 4), fill=(230, 236, 250, int(200 * alpha)))
                    d.text((q[0] + 8, q[1]), name, font=fc, fill=(215, 225, 245, int(190 * alpha)), anchor='lm')
        if pin and show_pin and intro is None and alpha >= 0.5:
            X, Z = self.to3(pin[0], pin[1])
            base = P(X, hgt, Z)
            grow = ease(t / 0.6)
            tip = P(X, hgt + 0.26 * grow, Z)
            for r0 in (0.0, 0.5):
                ph = (t * 0.8 + r0) % 1.0
                rr = 10 + 60 * ph
                d.ellipse((base[0] - rr, base[1] - rr * 0.6, base[0] + rr, base[1] + rr * 0.6), outline=GOLD + (int(230 * (1 - ph) * alpha),), width=3)
            d.ellipse((base[0] - 8, base[1] - 5, base[0] + 8, base[1] + 5), fill=GOLD + (al,))
            d.line((base[:2], tip[:2]), fill=(255, 255, 255, al), width=4)
            d.ellipse((tip[0] - 12, tip[1] - 12, tip[0] + 12, tip[1] + 12), fill=RED + (al,), outline=(255, 255, 255, al), width=3)
            if grow >= 1:
                lf = F('h', max(24, int(min(bw, bh) * 0.055)))
                name = pin[2]
                bw_ = tw(name, lf) + 36
                bh_ = lf.size * 1.5
                lx = min(max(8, tip[0] - bw_ / 2), bw - bw_ - 8)
                ly = max(6, tip[1] - bh_ - 16)
                d.rounded_rectangle((lx, ly, lx + bw_, ly + bh_), 8, fill=(255, 255, 255, int(240 * alpha)))
                d.text((lx + bw_ / 2, ly + bh_ / 2), name, font=lf, fill=(12, 22, 48), anchor='mm')
        img.alpha_composite(layer, (x0, y0))


# ---------------------------------------------------------------- backdrop and marks

def backdrop():
    img = Image.new('RGBA', (W, H), (0, 0, 0, 255))
    d = ImageDraw.Draw(img)
    for y in range(H):
        s = y / H
        c = tuple(int(NAVY[i] * (1 - s) + NAVY2[i] * s) for i in range(3))
        d.line((0, y, W, y), fill=c + (255,))
    bands = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    b = ImageDraw.Draw(bands)
    for k in range(6):
        x0 = -400 + k * 420
        b.polygon([(x0, H), (x0 + 220, H), (x0 + 900, 0), (x0 + 680, 0)], fill=(255, 255, 255, 9))
    return Image.alpha_composite(img, bands)


def wordmark(d, x, y, size):
    fm = F('n9', size)
    d.text((x, y), 'News', font=fm, fill=RED)
    d.text((x + tw('News', fm), y), 'Edition', font=fm, fill=WHITE)


def marks(d, day_label):
    d.rounded_rectangle((44, 30, 404, 94), 10, fill=(8, 16, 34, 225))
    wordmark(d, 66, 38, 42)
    if day_label:
        fl = F('h', 30)
        d.rounded_rectangle((418, 30, 418 + tw(day_label, fl) + 40, 94), 10, fill=RED + (235,))
        d.text((438, 62), day_label, font=fl, fill=WHITE, anchor='lm')


def ticker_bar(d):
    d.rectangle((0, TK_Y - 6, W, TK_Y), fill=GOLD + (255,))
    d.rectangle((0, TK_Y, W, H), fill=(255, 255, 255, 255))
    d.rectangle((0, TK_Y, 300, H), fill=RED + (255,))
    d.text((150, TK_Y + 36), 'UP बुलेटिन', font=F('h', 38), fill=WHITE, anchor='mm')


def frame_for(d, placement):
    x, y, w, h = placement
    # a white edge and a dark inside: for a frame where the picture is not on yet, the window is never a white box
    d.rectangle((x - 8, y - 8 if y > 0 else 0, x + w + 8, y + h + 8), fill=(255, 255, 255, 255))
    d.rectangle((x, y, x + w, y + h), fill=(8, 14, 30, 255))
    d.rectangle((x - 8, y + h, x + w + 8, y + h + 8), fill=RED + (255,))


def pill(d, x, y, text, size=34):
    f = F('h', size)
    w = tw(text, f) + 40
    d.rectangle((x, y, x + w, y + size * 1.6), fill=RED + (255,))
    d.text((x + 20, y + size * 0.8), text, font=f, fill=WHITE, anchor='lm')
    return y + size * 1.6


# ---------------------------------------------------------------- shots

def shot_sting(img, d, s, t, ctx):
    """The story's opening: its pictures (or, with no clip, the map) large, the number and headline sliding in."""
    right = BIG[0] - 20 if not s.get('noclip') else W
    ctx['map'].draw(img, (0, 80, right, TK_Y - 20), ctx['clock'], s.get('place', ''), zoom=min(1.0, t / 2.0),
                    alpha=0.45 if not s.get('noclip') else 0.9, labels=bool(s.get('noclip')), show_pin=False)
    bw = BIG[0] - 20 if not s.get('noclip') else 1500
    band = Image.new('RGBA', (bw, 360), (6, 12, 28, 235))
    img.alpha_composite(band, (0, 330))
    d.rectangle((0, 330, bw, 338), fill=RED + (255,))
    x = int(60 - (1 - ease(t * 3)) * 400)
    f = F('n9', 170)
    d.text((x, 510), s['number'], font=f, fill=RED, anchor='lm')
    block(d, x + 300, 400, s['headline'], (70, 64, 58, 52), bw - 400, 3, GOLD, t=t * 1.3)
    if not s.get('noclip'):
        frame_for(d, BIG)


def shot_map(img, d, s, t, ctx):
    ctx['map'].draw(img, (0, 100, W, 780), ctx['clock'], s.get('place', ''), zoom=min(1.0, 0.35 + t / 5.0))
    if s.get('place'):
        pill(d, 60, 120, s['place'], 38)
    panel = Image.new('RGBA', (W - 120, 200), CARD + (238,))
    img.alpha_composite(panel, (60, 790))
    d.rectangle((60, 790, 72, 990), fill=RED + (255,))
    d.text((100, 812), s.get('label', 'मुख्य बात'), font=F('h', 32), fill=GOLD)
    block(d, 100, 860, s['text'], (66, 60, 54, 48), W - 240, 2, WHITE, t=t)


def shot_big(img, d, s, t, ctx):
    ctx['map'].draw(img, (0, 120, BIG[0] - 20, TK_Y - 40), ctx['clock'], s.get('place', ''), zoom=0.2, alpha=0.18, labels=False)
    y = 130
    if s.get('place'):
        y = pill(d, 60, y, s['place'], 34) + 30
    y = block(d, 60, y, s.get('kicker') or s['headline'], (60, 54, 50), BIG[0] - 140, 2, GOLD, t=1) + 30
    d.rectangle((60, y, 240, y + 8), fill=GOLD + (255,))
    block(d, 60, y + 40, s['text'], (76, 68, 62, 56, 50), BIG[0] - 140, 4, WHITE, t=t)
    if s.get('foot'):
        ff = F('h', 34)
        d.text((60, TK_Y - 70), s['foot'], font=ff, fill=SOFT)
    frame_for(d, BIG)


def shot_studio(img, d, s, t, ctx):
    x = 60
    y = 122
    if s.get('place'):
        y = pill(d, x, y, s['place'], 34) + 20
    block(d, x, y, s['headline'], (60, 54, 50), WIN[0] - 120, 2, GOLD, t=1)
    ctx['map'].draw(img, (10, 360, 640, 990), ctx['clock'], s.get('place', ''), zoom=0.25)
    kx0, ky0, kx1, ky1 = 650, 360, WIN[0] - 40, 990
    d.rectangle((kx0, ky0, kx1, ky1), fill=CARD + (255,))
    d.rectangle((kx0, ky0, kx0 + 10, ky1), fill=RED + (255,))
    d.text((kx0 + 40, ky0 + 34), s.get('label', 'मुख्य बात'), font=F('h', 32), fill=GOLD)
    block(d, kx0 + 40, ky0 + 100, s['text'], (66, 60, 54, 48), kx1 - kx0 - 70, 6, WHITE, t=t)
    if s.get('foot'):
        fit_font, lines, lh = fit(s['foot'], (32, 28), kx1 - kx0 - 70, 2)
        for k, ln in enumerate(lines):
            d.text((kx0 + 40, ky1 - 40 - lh * (len(lines) - k)), ln, font=fit_font, fill=SOFT)
    frame_for(d, WIN)


def shot_byte(img, d, s, t, ctx):
    """The speaker's own words: name and post, then what they say in large type filling the left side (a quote copied
    from the source), or, with no quote, what the story is about under a "बयान" label."""
    ctx['map'].draw(img, (0, 120, BIG[0] - 20, TK_Y - 40), ctx['clock'], s.get('place', ''), zoom=0.2, alpha=0.12, labels=False)
    x, maxw = 70, BIG[0] - 150
    y = 140
    name = s.get('speaker') or ''
    if name:
        nf, nl, nh = fit(name, (92, 84, 76, 68), maxw, 1)
        d.text((x, y), nl[0], font=nf, fill=WHITE)
        y += nh + 14
    if s.get('post'):
        pf, pl, ph = fit(s['post'], (42, 38, 34), maxw - 40, 1)
        d.rectangle((x, y, x + tw(pl[0], pf) + 40, y + ph + 18), fill=RED + (255,))
        d.text((x + 20, y + 9), pl[0], font=pf, fill=WHITE)
        y += ph + 70
    if s.get('quote'):
        d.text((x - 10, y - 40), '“', font=F('h', 220), fill=RED)
        block(d, x + 10, y + 110, s['quote'], (96, 88, 80, 72, 64), maxw - 10, 5, GOLD, t=max(0.0, t - 0.15))
    elif s.get('text'):
        d.text((x, y), s.get('label', 'बयान'), font=F('h', 44), fill=GOLD)
        d.rectangle((x, y + 70, x + 200, y + 80), fill=GOLD + (255,))
        block(d, x, y + 120, s['text'], (84, 76, 68, 60), maxw, 4, WHITE, t=t)
    frame_for(d, BIG)


def shot_hook(img, d, s, t, ctx):
    """The opening's fast cuts: one top story's pictures large, its headline in big type, "बड़ी खबर k/n"."""
    ctx['map'].draw(img, (0, 120, BIG[0] - 20, TK_Y - 40), ctx['clock'], s.get('place', ''), zoom=0.3, alpha=0.2, labels=False)
    x, maxw = 70, BIG[0] - 150
    kf = F('h', 46)
    k = s.get('kicker', 'बड़ी खबर')
    kx = int(x - (1 - ease(t * 4)) * 300)
    d.rectangle((kx, 170, kx + tw(k, kf) + 50, 250), fill=RED + (255,))
    d.text((kx + 25, 182), k, font=kf, fill=WHITE)
    y = 300
    if s.get('place'):
        d.text((x, y), s['place'], font=F('h', 44), fill=GOLD)
        y += 90
    block(d, x, y, s['text'], (104, 96, 88, 80, 72), maxw, 4, WHITE, t=t, dy=80)
    frame_for(d, BIG)


def shot_points(img, d, s, t, ctx):
    ctx['map'].draw(img, (1240, 110, 1900, 620), ctx['clock'], s.get('place', ''), zoom=0.5)
    y = 130
    if s.get('place'):
        y = pill(d, 60, y, s['place'], 34) + 30
    y = block(d, 60, y, s['headline'], (58, 52, 48), 1120, 2, GOLD, t=1) + 40
    d.text((60, y), s.get('label', 'मुख्य बात'), font=F('h', 40), fill=GOLD)
    d.rectangle((60, y + 64, 260, y + 72), fill=GOLD + (255,))
    block(d, 60, y + 110, s['text'], (84, 76, 68, 60), 1140, 4, WHITE, t=t)


def shot_fact(img, d, s, t, ctx):
    """A story without pictures: one key point at a time as a large card, with its figure (a number in the point or
    the headline) drawn big beside it, or the point's number."""
    import re as _re
    ctx['map'].draw(img, (0, 100, W, TK_Y - 20), ctx['clock'], s.get('place', ''), zoom=0.6, alpha=0.12, labels=False)
    y = 130
    if s.get('place'):
        y = pill(d, 70, y, s['place'], 36) + 30
    block(d, 70, y, s['headline'], (58, 52, 48), 1500, 2, GOLD, t=1)
    fig = s.get('figure') or ''
    for src in ([] if fig else [s['text'], s['headline']]):
        m = _re.search(r'[0-9][0-9.,]*[0-9]\s*(%|प्रतिशत|करोड़|लाख|हजार)?|[0-9]\s*(%|प्रतिशत|करोड़|लाख|हजार)', src)
        if m and not _re.fullmatch(r'20[0-9][0-9]', m.group(0).strip()):
            fig = m.group(0).replace('प्रतिशत', '%').replace(' ', '')
            break
    cx = int(70 - (1 - ease(t * 3)) * 500)
    d.rectangle((cx, 400, cx + 560, 900), fill=RED + (255,))
    if fig:
        bf = next((F('h', z) for z in (220, 190, 160, 130, 110, 90) if tw(fig, F('h', z)) <= 500), F('h', 80))
        d.text((cx + 280, 650), fig, font=bf, fill=WHITE, anchor='mm')
    else:
        # no figure to show: the card says which key point this is
        d.text((cx + 280, 580), 'मुख्य बात', font=F('h', 64), fill=WHITE, anchor='mm')
        d.text((cx + 280, 720), s.get('n', ''), font=F('h', 120), fill=WHITE, anchor='mm')
    block(d, 700, 470, s['text'], (88, 80, 72, 64), 1150, 4, WHITE, t=t, dy=60)


def shot_close(img, d, s, t, ctx):
    """The end: the question to the viewer sliding in over the slowly turning map, and the subscribe line."""
    ctx['map'].draw(img, (700, 110, 1900, 990), ctx['clock'], '', zoom=min(1.0, t / 8.0) * 0.3, alpha=0.5, labels=False)
    x = int(90 - (1 - ease(t * 2.5)) * 600)
    block(d, x, 300, s.get('text', 'आपके लिए आज की सबसे बड़ी खबर कौन सी है?'), (86, 78, 70), 1000, 3, GOLD, t=t)
    d.text((x, 640), 'कमेंट में अपनी राय लिखिए', font=F('h', 50), fill=WHITE)
    if t > 0.8:
        sub = 'हर रात UP बुलेटिन: सब्सक्राइब करें News Edition'
        sf = F('h', 44)
        pulse = int(6 * math.sin(t * 5))
        d.rectangle((x - pulse, 760 - pulse, x + tw(sub, sf) + 60 + pulse, 850 + pulse), fill=RED + (255,))
        d.text((x + 30, 776), sub, font=sf, fill=WHITE)


def shot_title(img, d, s, t, ctx):
    ctx['map'].draw(img, (640, 110, 1900, 990), ctx['clock'], '', intro=min(1.0, t / 1.6))
    x = int(90 - (1 - ease(t * 3)) * 500)
    d.text((x, 330), 'UP बुलेटिन', font=F('h', 118), fill=WHITE)
    if t > 0.25:
        x2 = int(94 - (1 - ease((t - 0.25) * 3)) * 500)
        d.text((x2, 500), s.get('date', ''), font=F('h', 56), fill=GOLD)
        d.rectangle((x2, 600, x2 + int(286 * ease((t - 0.25) * 2)), 612), fill=RED + (255,))
    if t > 0.5:
        x3 = int(94 - (1 - ease((t - 0.5) * 3)) * 500)
        d.text((x3, 650), 'उत्तर प्रदेश की बड़ी खबरें', font=F('h', 46), fill=SOFT)


SHOTS = {'sting': shot_sting, 'map': shot_map, 'big': shot_big, 'studio': shot_studio, 'byte': shot_byte,
         'points': shot_points, 'title': shot_title, 'hook': shot_hook, 'fact': shot_fact, 'close': shot_close}
PLACEMENT = {'sting': BIG, 'big': BIG, 'byte': BIG, 'studio': WIN, 'hook': BIG}


def render_layer(path, dur, shots, ctx):
    """Writes the graphics under the clip for one part: shots is [(start, end, kind, spec)], times in seconds."""
    base = ctx.get('_base')
    if base is None:
        base = backdrop()
        bd = ImageDraw.Draw(base)
        marks(bd, ctx.get('day_label', ''))
        ticker_bar(bd)
        ctx['_base'] = base
    n = int(math.ceil(dur * LFPS)) + 1
    p = subprocess.Popen(['ffmpeg', '-y', '-v', 'error', '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', f'{W}x{H}', '-r', str(LFPS),
                          '-i', '-', '-c:v', 'qtrle', path], stdin=subprocess.PIPE)
    for k in range(n):
        t = k / LFPS
        cur = next((sh for sh in shots if sh[0] <= t < sh[1]), shots[-1])
        img = base.copy()
        d = ImageDraw.Draw(img)
        ctx['clock'] = ctx.get('t0', 0.0) + t
        SHOTS[cur[2]](img, d, cur[3], t - cur[0], ctx)
        p.stdin.write(img.tobytes())
    p.stdin.close()
    if p.wait() != 0:
        raise RuntimeError('graphics layer could not be written')
    ctx['t0'] = ctx.get('t0', 0.0) + dur
    return path
