#!/usr/bin/env python3
"""NewsEdition automatic 3D news package renderer.

Renders any story from a package spec (JSON) into a 16:9 video or a 9:16 Short, with the 3D look of the
Jan Aashirwad Yatra package (3D numbers, 3D state map, 3D bars, 3D rath/crowd/stage, photo cards, poll).
All graphics are drawn in code; photos come only from the spec (licensed, credited in the description).

Usage: pkg_render.py spec.json W H start_frame end_frame out.mp4|out.png
The spec carries per-scene durations (filled in from the voiceover) and the photo files.
"""
import sys, json, math, subprocess, os
import numpy as np
from PIL import Image, ImageDraw

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import render4 as R4
from render4 import F, A, eo, eio, prog, clamp, fadein_out, rrect, tw, wrap, text, RED, GOLD, WHITE, INK, GREY, NAVY
import yatra3d
from yatra3d import Cam, box as box3, project_faces, draw_items

FPS = 25
GEO = os.environ.get('PKG_GEO', os.path.join(HERE, 'geo'))
INTRO_STING = 1.2


def load_geo():
    states = json.load(open(os.path.join(GEO, 'india_states.json')))
    cities = json.load(open(os.path.join(GEO, 'india_cities.json')))
    gaz = {}
    for nm, st, lat, lon, pop in cities:
        gaz[nm.lower()] = (lon, lat, st)
    # common alternative names
    alias = {'ayodhya': 'faizabad', 'prayagraj': 'allahabad', 'gurugram': 'gurgaon', 'bengaluru': 'bangalore',
             'mumbai': 'bombay', 'kolkata': 'calcutta', 'chennai': 'madras'}
    for a_, b_ in alias.items():
        if b_ in gaz and a_ not in gaz:
            gaz[a_] = gaz[b_]
    return states, gaz


class Pkg(R4.R):
    def __init__(self, spec, W, H):
        self.spec = spec
        self.short = H > W
        # timeline
        scenes = []
        t = 0.0
        for i, sc in enumerate(spec['scenes']):
            d = float(sc.get('dur', 4.0))
            scenes.append((i, t, t + d))
            t += d
            if i == 0 and not self.short and spec.get('sting', True):
                scenes.append(('sting', t, t + INTRO_STING))
                t += INTRO_STING
        self.timeline = scenes
        self.total = t
        R4.TICKER = '     •     '.join(spec.get('ticker', [])) + '     •     '
        R4.SCENES = [(str(n), a, b) for n, a, b in scenes]
        self.states, self.gaz = load_geo()
        self.region = spec.get('region', 'Uttar Pradesh')
        if self.region not in self.states or self.region in ('Jammu and Kashmir', 'Ladakh'):
            self.region = None
        super().__init__(W, H)
        if self.region:
            self.geom = {'coordinates': [self.states[self.region]]}
        # lower thirds from map pins
        R4.LOWER3 = []

    # ---------- photos (licensed only, from the spec) ----------
    def load_photos(self):
        self.photos = {}
        # On-screen source tag only where the source's policy asks for a prominent credit (PIB, PMO photos); a Commons
        # photo's credit stays in the YouTube description (owner's rule).
        self.CREDIT = {k: p['tag'] for k, p in (self.spec.get('photos') or {}).items() if p.get('tag')}
        for k, p in (self.spec.get('photos') or {}).items():
            try:
                im = Image.open(p['file']).convert('RGB')
                if p.get('crop'):
                    im = im.crop(tuple(p['crop']))
                self.photos[k] = im
            except Exception as e:
                print('photo skipped', k, e, file=sys.stderr)

    def has(self, k):
        return bool(k) and k in self.photos

    # ---------- timeline helpers ----------
    def current(self, t):
        for n, a, b in self.timeline:
            if a <= t < b:
                return n, a, b
        n, a, b = self.timeline[-1]
        return n, a, b

    def scene(self, im, d, t):
        n, a, b = self.current(t)
        if n == 'sting':
            return self.sc_sting(im, d, t, a, b)
        sc = self.spec['scenes'][n]
        getattr(self, 'g_' + sc['type'])(im, d, t, a, b, sc)

    def frame(self, t):
        im = self.bg.copy()
        d = ImageDraw.Draw(im, 'RGBA')
        self.beams(d, t)
        self.particles(d, t)
        self.scene(im, d, t)
        n, a, b = self.current(t)
        typ = 'sting' if n == 'sting' else self.spec['scenes'][n]['type']
        if typ not in ('sting', 'end', 'street', 'stage'):
            z = 1.0 + 0.03 * clamp((t - a) / max(0.1, b - a))
            W, H = self.W, self.H
            cw, ch = W / z, H / z
            im = im.crop((int((W - cw) / 2), int((H - ch) / 2), int((W + cw) / 2), int((H + ch) / 2))).resize((W, H), Image.BILINEAR)
            d = ImageDraw.Draw(im, 'RGBA')
        self.chrome(im, d, t)
        if self.spec.get('captions') and self.V and typ not in ('sting', 'end'):
            self.captions(d, t, n, a, typ)
        self.progress(d, t)
        self.wipe(d, t)
        for _, a0, _ in self.timeline[1:]:
            if a0 <= t < a0 + 0.12:
                d.rectangle((0, 0, self.W, self.H), fill=(255, 255, 255, int(110 * (1 - (t - a0) / 0.12))))
        return im

    def particles(self, d, t):
        if not hasattr(self, '_pt'):
            import random
            rnd = random.Random(9)
            self._pt = [(rnd.uniform(0, self.W), rnd.uniform(0, self.H), rnd.uniform(8, 30), rnd.uniform(1.5, 4.5), rnd.uniform(0, 6.28)) for _ in range(45)]
        for x, y, sp, r, ph in self._pt:
            yy = (y - t * sp * self.s) % self.H
            xx = x + 20 * self.s * math.sin(t * 0.5 + ph)
            rr = r * self.s
            d.ellipse((xx - rr, yy - rr, xx + rr, yy + rr), fill=(255, 200, 120, int(40 + 30 * math.sin(t * 2 + ph))))

    def progress(self, d, t):
        W, s = self.W, self.s
        h = max(4, int(8 * s))
        p = clamp(t / max(0.1, self.total))
        d.rectangle((0, 0, W, h), fill=(255, 255, 255, 40))
        d.rectangle((0, 0, W * p, h), fill=A(GOLD, 1.0))
        d.rectangle((W * p - 10 * s, 0, W * p, h), fill=A(RED, 1.0))

    def captions(self, d, t, n, a, typ):
        sc = self.spec['scenes'][n]
        words = sc.get('words')
        if not words:
            return
        off = a + (0.12 if typ == 'hook' else 0.2)
        rel = t - off
        chunks = [words[i:i + 3] for i in range(0, len(words), 3)]
        cur = None
        for ch in chunks:
            if ch[0][1] - 0.05 <= rel <= ch[-1][2] + 0.25:
                cur = ch
        if not cur:
            return
        W, s = self.W, self.s
        f = F('n9', 78 * s)
        sp = 22 * s
        widths = [tw(w[0], f) for w in cur]
        total = sum(widths) + sp * (len(cur) - 1)
        x = W / 2 - total / 2
        y = 1450 * s
        pop = 1.0
        d.rounded_rectangle((x - 30 * s, y - 62 * s, x + total + 30 * s, y + 62 * s), 24 * s, fill=(0, 0, 0, 150))
        for w, wd in zip(cur, widths):
            on = w[1] <= rel <= w[2] + 0.08
            col = GOLD if on else WHITE
            d.text((x, y), w[0], font=f, fill=col + (255,), anchor='lm', stroke_width=int(5 * s), stroke_fill=(0, 0, 0))
            if on:
                d.rectangle((x, y + 52 * s, x + wd, y + 58 * s), fill=A(RED, 1.0))
            x += wd + sp

    def wipe(self, d, t):
        W, H = self.W, self.H
        for (_, a, _) in self.timeline[1:]:
            if a - 0.25 <= t <= a + 0.25:
                p = (t - (a - 0.25)) / 0.5
                x = -W * 0.4 + p * W * 1.8
                k = H * 0.35
                d.polygon([(x - 160 * self.s, 0), (x, 0), (x - k, H), (x - k - 160 * self.s, H)], fill=(205, 18, 38, 230))
                d.polygon([(x - 200 * self.s, 0), (x - 170 * self.s, 0), (x - k - 170 * self.s, H), (x - k - 200 * self.s, H)], fill=(245, 178, 30, 200))

    # ---------- chrome (logo, tag, date, strap, ticker) ----------
    def chrome(self, im, d, t):
        W, H, s, V = self.W, self.H, self.s, self.V
        n, a0, b0 = self.current(t)
        typ = 'sting' if n == 'sting' else self.spec['scenes'][n]['type']
        if typ in ('sting', 'end'):
            return
        hook_end = self.timeline[0][2]
        a = min(eo(t / 0.3), 1.0)
        full = t >= hook_end or self.short
        fa = a * (eo((t - hook_end) / 0.5) if not self.short else eo((t - 0.6) / 0.5))
        h = 46 * s if not V else 50 * s
        f = F('i8', h * 0.62)
        wl = tw('NEWS', f) + h * 0.5 + tw('EDITION', f) + h * 0.5
        top = 50 * s if not V else 140 * s
        self.wordmark(d, W - 50 * s - wl, top, h, a)
        ft = F('n7', 26 * s)
        tag = self.spec.get('tag', 'बड़ी ख़बर')
        tx = 50 * s
        pw = tw(tag, ft) + 34 * s
        blink = 0.75 + 0.25 * math.sin(t * 6)
        d.rectangle((tx, top, tx + pw, top + h), fill=A(RED, a))
        d.ellipse((tx + 12 * s, top + h / 2 - 5 * s, tx + 22 * s, top + h / 2 + 5 * s), fill=A(WHITE, a * blink))
        d.text((tx + 30 * s, top + h / 2), tag, font=ft, fill=A(WHITE, a), anchor='lm')
        date = self.spec.get('date', '')
        if date:
            fd = F('b', 26 * s)
            d.rectangle((tx + pw, top, tx + pw + tw(date, fd) + 30 * s, top + h), fill=(0, 0, 0, int(140 * a)))
            d.text((tx + pw + 15 * s, top + h / 2), date, font=fd, fill=A(WHITE, a), anchor='lm')
        if not full or fa <= 0.01:
            return
        a = fa
        if V:
            sy = 1385 * s; sx0, sx1 = 40 * s, W - 40 * s
        else:
            sy = H - 230 * s; sx0, sx1 = 90 * s, W - 90 * s
        sc = self.spec['scenes'][n]
        l3 = None
        for (b_, e_, nm, ti, ph) in R4.LOWER3:
            if b_ <= t <= e_:
                l3 = (b_, e_, nm, ti, ph)
        sa = a
        if l3:
            b_, e_, nm, ti, ph = l3
            p = eo((t - b_) / 0.4) * eo((e_ - t) / 0.3)
            self.lower_third(im, d, sx0, sy, sx1, nm, ti, p, ph if self.has(ph) else None, t - b_)
            sa = a * (1 - p)
        if sa > 0.01 and typ != 'poll' and not (self.spec.get('captions') and V and sc.get('words')):
            st = sc.get('strap') or self.spec.get('strap') or ['', '']
            if st and st[1]:
                self.strap(d, sx0, sy, sx1, st[0] or self.spec.get('kicker', ''), st[1], sa, t)
        th = int(64 * s)
        ty = H - th if not V else int(1560 * s)
        fb = F('n7', 28 * s)
        boxw = tw('न्यूज़ एडिशन', fb) + 40 * s
        d.rectangle((0, ty, W, ty + th), fill=(4, 10, 24, int(235 * a)))
        d.rectangle((0, ty, W, ty + max(2, int(3 * s))), fill=A(RED, a))
        off = int((t * 150 * s) % max(1, self.ticker_period))
        strip = self.ticker_img.crop((off, 0, off + W, th))
        if a < 1:
            strip.putalpha(strip.getchannel('A').point(lambda v: int(v * a)))
        im.paste(strip, (int(boxw + 10 * s), ty), strip)
        d.rectangle((0, ty, boxw, ty + th), fill=A(RED, a))
        d.text((boxw / 2, ty + th / 2), 'न्यूज़ एडिशन', font=fb, fill=A(WHITE, a), anchor='mm')

    def big_num(self, d, cx, cy, num, label, t0, t, col=GOLD, size=420):
        face = 'o7' if num.isdigit() else 'h'
        maxw = self.W * 0.84
        while size > 120 and tw(num, F(face, size * self.s)) + 40 * self.s > maxw:
            size -= 20
        super().big_num(d, cx, cy, num, label, t0, t, col, size)

    # ================= scenes =================
    def g_hook(self, im, d, t, a, b, sc):
        """Number or question in 3D, then the hook lines (and the main face if there is one)."""
        self._im = im
        W, H, s, V = self.W, self.H, self.s, self.V
        cx, cy = W / 2, H * (0.44 if not V else 0.38)
        tt = t - a
        for i in range(3):
            x = W * (0.1 + 0.35 * i) + math.sin(t * 1.5 + i) * 30 * s
            d.polygon([(x, 0), (x + 40 * s, 0), (x - H * 0.4 + 40 * s, H), (x - H * 0.4, H)], fill=(205, 18, 38, 40))
        dur = b - a
        num = sc.get('number')
        seq = sc.get('seq')
        split = sc.get('split') or (min(2.0, dur * 0.42) if (num or seq) else 0)
        if seq and tt < split:
            k = min(len(seq) - 1, int(tt / (split / len(seq))))
            t0k = a + k * split / len(seq)
            val, lab = seq[k]
            col = GOLD if k == len(seq) - 1 else WHITE
            shake = 18 * s * math.exp(-(t - t0k) * 9) * math.sin((t - t0k) * 80) if k else 0
            self.big_num(d, cx + shake, cy, str(val), lab, t0k + 0.02, t, col=col, size=440)
            if k and t - t0k < 0.12:
                d.rectangle((0, 0, W, H), fill=(255, 255, 255, int(150 * (1 - (t - t0k) / 0.12))))
            if k == len(seq) - 1:
                q = eo(prog(t, t0k + 0.25, 0.3))
                yy = cy + 360 * s
                lab2 = sc.get('arrow', f"{seq[0][0]} से सीधे {seq[-1][0]}")
                d.text((cx, yy), lab2, font=F('h', 64 * s), fill=A(WHITE, q), anchor='mm')
            return
        if num and tt < split:
            self.big_num(d, cx, cy, str(num), sc.get('label', ''), a + 0.1, t, size=360 if len(str(num)) > 3 else 420)
            return
        t1 = a + split
        ph = sc.get('photo')
        lines = sc.get('lines') or [sc.get('text', '')]
        p = eo(prog(t, t1, 0.45))
        if self.has(ph):
            if not V:
                bx = (150 * s - (1 - p) * 300 * s, 170 * s, 650 * s - (1 - p) * 300 * s, 850 * s)
                tx, ty, maxw = 760 * s, 260 * s, W - 860 * s
            else:
                bx = (W / 2 - 250 * s, 300 * s - (1 - p) * 200 * s, W / 2 + 250 * s, 900 * s - (1 - p) * 200 * s)
                tx, ty, maxw = 70 * s, 990 * s, W - 140 * s
            self.photo_card(im, d, ph, bx, p, zoom=1.0 + 0.05 * prog(t, t1, dur))
            nm = (self.spec.get('photos', {}).get(ph) or {}).get('name', '')
            if nm:
                d.text(((bx[0] + bx[2]) / 2, bx[3] - 40 * s), nm, font=F('h', 44 * s), fill=A(WHITE, p), anchor='mm')
        elif self.map_fallback(im, d, t, a, b):
            tx, ty, maxw = (760 * s, 260 * s, W - 860 * s) if not V else (70 * s, 990 * s, W - 140 * s)
        else:
            tx, maxw = (140 * s, W - 280 * s) if not V else (70 * s, W - 140 * s)
            ty = H * (0.28 if not V else 0.30)
        yy = ty
        text_hook = not num and not seq
        if text_hook:
            # No number in the story: the shock line itself is the hook, big, with a flash and a red tag.
            if t - a < 0.14:
                d.rectangle((0, 0, W, H), fill=(255, 255, 255, int(170 * (1 - (t - a) / 0.14))))
            qtag = eo(prog(t, a, 0.25))
            tag = self.spec.get('tag', 'बड़ी ख़बर')
            ft = F('h', 54 * s)
            pulse = 0.85 + 0.15 * math.sin(t * 9)
            rrect(d, (tx, yy - 110 * s, tx + tw(tag, ft) + 60 * s, yy - 20 * s), 14 * s, A(RED, qtag * pulse))
            d.text((tx + 30 * s, yy - 65 * s), tag, font=ft, fill=A(WHITE, qtag), anchor='lm')
        for i, ln in enumerate(lines[:3]):
            big = i > 0 or len(lines) == 1
            sz = (110 if big else 64) * s * (0.9 if V else 1)
            if text_hook:
                sz = ((120 if big else 76) if not (V and self.has(ph)) else (96 if big else 64)) * s * (0.92 if V else 1)
            f = F('h', sz)
            parts = [ln]
            if text_hook and tw(ln, f) > maxw:
                parts = wrap(ln, f, maxw)[:2]
            for part in parts:
                while tw(part, f) > maxw and f.size > 30:
                    f = F('h', f.size - 4)
                q = eo(prog(t, t1 + (0.1 if text_hook else 0.3) + i * 0.45, 0.35))
                d.text((tx + (1 - q) * 60 * s, yy), part, font=f, fill=A(GOLD if big else WHITE, q), anchor='la', **({'stroke_width': int(4 * s), 'stroke_fill': (0, 0, 0)} if text_hook else {}))
                yy += f.size * 1.3
        # "stay with us" pulse in the last second (teaser of what is coming)
        q = eo(prog(t, b - 1.3, 0.3))
        if q > 0 and sc.get('stay', True):
            yb = H * (0.86 if not V else 0.70)
            pulse = 0.85 + 0.15 * math.sin(t * 10)
            lab = sc.get('stay_text', 'पूरी खबर आगे')
            fl = F('h', 60 * s)
            lw = tw(lab, fl) + 120 * s
            rrect(d, (cx - lw / 2, yb - 48 * s, cx + lw / 2, yb + 48 * s), 48 * s, A(RED, q * pulse))
            d.text((cx - 20 * s, yb), lab, font=fl, fill=A(WHITE, q), anchor='mm')
            ax = cx + lw / 2 - 50 * s
            d.polygon([(ax, yb - 22 * s), (ax + 26 * s, yb), (ax, yb + 22 * s)], fill=A(WHITE, q))

    def map_fallback(self, im, d, t, a, b):
        """No usable photo: the story's state as a 3D map (with the package's map pins, if any) fills the photo's place."""
        if not self.region:
            return False
        box = self.box
        x0, y0, x1, y1 = box
        s = self.s
        self.box = (x0 - 40 * s, y0 - 150 * s, x1, y1) if self.V else (x0 - 150 * s, y0 - 40 * s, x1, y1)
        try:
            self.g_map(im, d, t, a, b, {'places': self.spec.get('pins', []), 'title': ''})
        finally:
            self.box = box
        return True

    def low_map(self, im, d, t, a, b, top):
        """9:16 text scenes: the state's 3D map fills the empty space between the text (which ends at `top`) and the captions."""
        s = self.s
        if not self.V or not self.region or self.box[3] - top < 420 * s:
            return
        box = self.box
        room = box[3] - top
        size = min(1000.0, room / s * 1.55)
        self.box = (box[0], top + room * 0.52 - 360 * s, box[2], box[3])
        try:
            self.g_map(im, d, t, a, b, {'places': self.spec.get('pins', []) if room > 620 * s else [], 'title': '', 'size': size, 'side': False})
        finally:
            self.box = box

    def g_teaser(self, im, d, t, a, b, sc):
        """Open loop: who/where on top, then a pulsing 'at the end' question with a spinning 3D '?'."""
        self._im = im
        x0, y0, x1, y1 = self.box
        W, H, s, V = self.W, self.H, self.s, self.V
        al = fadein_out(t, a, b)
        ph = sc.get('photo')
        p = eo(prog(t, a + 0.1, 0.45)) * al
        if self.has(ph):
            if not V:
                pb = (x0 + 20 * s - (1 - p) * 150 * s, y0 + 20 * s, x0 + 520 * s - (1 - p) * 150 * s, y0 + 640 * s)
                tx, ty, maxw = x0 + 600 * s, y0 + 40 * s, x1 - (x0 + 600 * s)
            else:
                pb = (W / 2 - 230 * s, y0 - 10 * s, W / 2 + 230 * s, y0 + 520 * s)
                tx, ty, maxw = x0 + 10 * s, y0 + 560 * s, x1 - x0 - 20 * s
            self.photo_card(im, d, ph, pb, p, zoom=1.0 + 0.06 * prog(t, a, b - a), border=GOLD)
        elif self.map_fallback(im, d, t, a, b):
            tx, ty, maxw = (x0 + 600 * s, y0 + 40 * s, x1 - (x0 + 600 * s)) if not V else (x0 + 10 * s, y0 + 560 * s, x1 - x0 - 20 * s)
        else:
            tx, ty, maxw = x0 + 20 * s, y0 + 40 * s, x1 - x0 - 40 * s
        ft = F('h', (64 if not V else 76) * s)
        for i, ln in enumerate(wrap(sc.get('title', ''), ft, maxw)[:2]):
            d.text((tx + (1 - p) * 40 * s, ty + i * ft.size * 1.3), ln, font=ft, fill=A(WHITE, p), anchor='la')
        ta = a + 0.2 + float(sc.get('teaser_at', 2.0))
        q = eo(prog(t, ta, 0.35)) * al
        if q > 0:
            yb = ty + 190 * s
            pulse = 0.88 + 0.12 * math.sin(t * 9)
            lab = sc.get('teaser', '')
            fl = F('h', (56 if not V else 52) * s)
            while tw(lab, fl) + 70 * s > maxw and fl.size > 28:
                fl = F('h', fl.size - 3)
            lw = min(maxw, tw(lab, fl) + 70 * s)
            rrect(d, (tx, yb, tx + lw * eo(q), yb + 100 * s), 20 * s, A(RED, q * pulse))
            if q > 0.5:
                d.text((tx + 35 * s, yb + 50 * s), lab, font=fl, fill=A(WHITE, q), anchor='lm')
            qx = (tx + maxw - 120 * s) if not V else (x1 - 130 * s)
            qy = yb + (300 if not V else 175) * s
            self.text3d(im, '?', (300 if not V else 200) * s, (qx, qy), GOLD, (150, 90, 0), int(28 * s), rot=math.sin((t - ta) * 2.5) * 0.9, scale=0.6 + 0.4 * q, alpha=q)

    def g_headline(self, im, d, t, a, b, sc):
        x0, y0, x1, y1 = self.box
        s, V = self.s, self.V
        al = fadein_out(t, a, b)
        self.kicker(d, x0, y0 + 20 * s, sc.get('kicker', ''), eo(prog(t, a, 0.4)) * al, size=44)
        f = F('h', (96 if not V else 98) * s)
        lines = [l for seg in sc.get('title', '').split('|') for l in wrap(seg, f, x1 - x0 - 40 * s)]
        for i, ln in enumerate(lines[:4]):
            q = eo(prog(t, a + 0.25 + i * 0.3, 0.4)) * al
            d.text((x0 + (1 - q) * 50 * s, y0 + 120 * s + i * f.size * 1.3), ln, font=f, fill=A(WHITE if i else GOLD, q), anchor='la')
        sub = sc.get('sub')
        nsub = min(3, len(wrap(sub, F('b', 44 * s), x1 - x0 - 40 * s))) if sub else 0
        self.low_map(im, d, t, a, b, y0 + 180 * s + len(lines[:4]) * f.size * 1.3 + nsub * 60 * s)
        if sub:
            q = eo(prog(t, a + 1.2, 0.4)) * al
            fs = F('b', 44 * s)
            yy = y0 + 150 * s + len(lines[:4]) * f.size * 1.3
            for j, ln in enumerate(wrap(sub, fs, x1 - x0 - 40 * s)[:3]):
                d.text((x0, yy + j * fs.size * 1.35), ln, font=fs, fill=A(GREY, q), anchor='la')

    def g_number(self, im, d, t, a, b, sc):
        self._im = im
        W, H, s, V = self.W, self.H, self.s, self.V
        x0, y0, x1, y1 = self.box
        al = fadein_out(t, a, b)
        self.kicker(d, x0, y0 + 10 * s, sc.get('kicker', ''), eo(prog(t, a, 0.4)) * al, size=40)
        cx = W / 2 if V else x0 + 560 * s
        cy = y0 + (360 if not V else 380) * s
        num = str(sc.get('value', ''))
        import re as _re
        m = _re.search(r'[\d,.]+', num)
        if m and t < a + 1.0:
            raw = m.group(0)
            try:
                tgt = float(raw.replace(',', ''))
                cur = tgt * eo(clamp((t - a) / 0.9))
                dec = len(raw.split('.')[1]) if '.' in raw else 0
                txt = f"{cur:,.{dec}f}" if ',' in raw else f"{cur:.{dec}f}"
                num = num.replace(raw, txt)
            except ValueError:
                pass
        self.big_num(d, cx, cy, num, sc.get('label', ''), a + 0.1, t, size=300 if len(num) > 4 else 360)
        lines = sc.get('lines') or ([sc['sub']] if sc.get('sub') else [])
        fl = F('h', 52 * s)
        if not V:
            tx, ty, maxw = x0 + 1100 * s, y0 + 180 * s, x1 - (x0 + 1100 * s)
        else:
            tx, ty, maxw = x0 + 20 * s, y0 + 760 * s, x1 - x0 - 40 * s
        yy = ty
        lt = sc.get('line_times')
        for i, ln in enumerate(lines[:3]):
            for w_ in wrap(ln, fl, maxw)[:2]:
                q = eo(prog(t, a + (lt[i] + 0.2 if lt and i < len(lt) else 0.8 + i * 0.5), 0.4)) * al
                d.text((tx + (1 - q) * 40 * s, yy), w_, font=fl, fill=A(WHITE, q), anchor='la')
                yy += fl.size * 1.35
            yy += 18 * s

    def g_points(self, im, d, t, a, b, sc):
        x0, y0, x1, y1 = self.box
        s, V = self.s, self.V
        al = fadein_out(t, a, b)
        self.kicker(d, x0, y0 + 10 * s, sc.get('title', ''), eo(prog(t, a, 0.4)) * al, size=44)
        pts = sc.get('points', [])[:4]
        fp = F('h', (54 if not V else 60) * s)
        yy = y0 + 110 * s
        self.low_map(im, d, t, a, b, yy + sum(min(2, len(wrap(p_, fp, x1 - x0 - 160 * s))) * fp.size * 1.3 + 62 * s for p_ in pts) + 20 * s)
        step = (b - a - 1.0) / max(1, len(pts))
        tms = sc.get('times')
        for i, pt in enumerate(pts):
            q = eo(prog(t, a + (tms[i] + 0.2 if tms and i < len(tms) else 0.4 + i * min(1.2, step)), 0.4)) * al
            if q <= 0.01:
                continue
            lines = wrap(pt, fp, x1 - x0 - 160 * s)[:2]
            hgt = len(lines) * fp.size * 1.3 + 40 * s
            bx = (x0 + (1 - q) * 80 * s, yy, x1, yy + hgt)
            rrect(d, bx, 16 * s, (8, 16, 34, int(200 * q)))
            d.rectangle((bx[0], yy, bx[0] + 12 * s, yy + hgt), fill=A(RED if i % 2 == 0 else GOLD, q))
            d.text((bx[0] + 46 * s, yy + hgt / 2), str(i + 1), font=F('o7', 60 * s), fill=A(GOLD, q), anchor='mm')
            for j, ln in enumerate(lines):
                d.text((bx[0] + 100 * s, yy + 20 * s + j * fp.size * 1.3), ln, font=fp, fill=A(WHITE, q), anchor='la')
            yy += hgt + 22 * s

    def g_person(self, im, d, t, a, b, sc):
        x0, y0, x1, y1 = self.box
        W, s, V = self.W, self.s, self.V
        al = fadein_out(t, a, b)
        ph = sc.get('photo')
        p = eo(prog(t, a + 0.1, 0.45)) * al
        if self.has(ph):
            if not V:
                pb = (x0 + 20 * s - (1 - p) * 150 * s, y0 + 20 * s, x0 + 520 * s - (1 - p) * 150 * s, y0 + 640 * s)
                tx, ty, maxw = x0 + 600 * s, y0 + 40 * s, x1 - (x0 + 600 * s)
            else:
                pb = (W / 2 - 250 * s, y0 - 10 * s, W / 2 + 250 * s, y0 + 560 * s)
                tx, ty, maxw = x0 + 10 * s, y0 + 600 * s, x1 - x0 - 20 * s
            self.photo_card(im, d, ph, pb, p, zoom=1.0 + 0.05 * prog(t, a, b - a), border=GOLD)
        elif self.map_fallback(im, d, t, a, b):
            tx, ty, maxw = (x0 + 600 * s, y0 + 40 * s, x1 - (x0 + 600 * s)) if not V else (x0 + 10 * s, y0 + 600 * s, x1 - x0 - 20 * s)
        else:
            tx, ty, maxw = x0 + 20 * s, y0 + 40 * s, x1 - x0 - 40 * s
        d.text((tx, ty), sc.get('name', ''), font=F('h', 66 * s), fill=A(GOLD, p), anchor='la')
        d.text((tx, ty + 90 * s), sc.get('title', ''), font=F('b', 36 * s), fill=A(GREY, p), anchor='la')
        fl = F('h', (54 if not V else 48) * s)
        yy = ty + 170 * s
        for i, ln in enumerate(sc.get('lines', [])[:3]):
            for w_ in wrap(ln, fl, maxw)[:3]:
                q = eo(prog(t, a + 0.6 + i * 0.6, 0.4)) * al
                d.text((tx + (1 - q) * 40 * s, yy), w_, font=fl, fill=A(WHITE, q), anchor='la')
                yy += fl.size * 1.32
            yy += 14 * s

    def quote_tall(self, im, d, t, a, b, sc, photo, exact):
        """The 9:16 statement card: name and post beside the photo, the statement below in one box that ends above the captions."""
        x0, y0, x1, y1 = self.box
        s = self.s
        al = fadein_out(t, a, b)
        accent = RED if exact else GOLD
        p = eo(prog(t, a + 0.1, 0.45)) * al
        ptop = y0
        tx = x0 + 10 * s
        pw = 400 * s
        if photo:
            self.photo_card(im, d, photo, (x0 + 10 * s, ptop, x0 + 10 * s + pw, ptop + 480 * s), p, zoom=1.0 + 0.06 * prog(t, a, b - a), border=accent)
            tx = x0 + pw + 60 * s
        maxw = x1 - tx
        ty = ptop + (90 if photo else 10) * s
        self.kicker(d, tx, ty, sc.get('kicker', 'बयान' if exact else 'दावा'), p, col=accent, size=42)
        fn = F('h', 70 * s)
        for i, ln in enumerate(wrap(sc.get('name', ''), fn, maxw)[:3]):
            d.text((tx, ty + 80 * s + i * fn.size * 1.25), ln, font=fn, fill=A(WHITE, p), anchor='la')
        nn = len(wrap(sc.get('name', ''), fn, maxw)[:3])
        fs = F('b', 40 * s)
        for i, ln in enumerate(wrap(sc.get('title', ''), fs, maxw)[:2]):
            d.text((tx, ty + 96 * s + nn * fn.size * 1.25 + i * fs.size * 1.3), ln, font=fs, fill=A(GREY, p), anchor='la')
        qt = (ptop + 530 * s) if photo else (ty + 230 * s + nn * fn.size * 1.25)
        size = 84.0
        while True:
            fq = F('h', size * s)
            lines = [l for seg in sc.get('quote', '').split('|') for l in wrap(seg, fq, x1 - x0 - 110 * s)]
            if len(lines) * fq.size * 1.3 + 80 * s <= y1 - qt or size <= 44:
                break
            size -= 4
        q0 = eo(prog(t, a + 0.35, 0.4)) * al
        qb = min(y1, qt + len(lines) * fq.size * 1.3 + 80 * s)
        if not photo:
            self.low_map(im, d, t, a, b, qb + 20 * s)
        rrect(d, (x0, qt, x1, qb), 20 * s, (8, 16, 34, int(215 * q0)))
        d.rectangle((x0, qt, x0 + 14 * s, qb), fill=A(accent, q0))
        for i, ln in enumerate(lines):
            q = eo(prog(t, a + 0.5 + i * 0.35, 0.45)) * al
            txt = ('“' if exact and i == 0 else '') + ln + ('”' if exact and i == len(lines) - 1 else '')
            d.text((x0 + 60 * s + (1 - q) * 40 * s, qt + 36 * s + i * fq.size * 1.3), txt, font=fq, fill=A(GOLD if i == 0 else WHITE, q), anchor='la')

    def g_quote(self, im, d, t, a, b, sc):
        ph = sc.get('photo')
        exact = sc.get('exact', True)
        if self.V:
            return self.quote_tall(im, d, t, a, b, sc, ph if self.has(ph) else None, exact)
        self.quote_card(im, d, t, a, b, sc.get('quote', ''), sc.get('name', ''), sc.get('title', ''),
                        sc.get('kicker', 'बयान' if exact else 'दावा'), quoted=exact,
                        accent=RED if exact else GOLD, photo=ph if self.has(ph) else None)

    def g_versus(self, im, d, t, a, b, sc):
        if self.has(sc.get('a')) and self.has(sc.get('b')):
            pa, pb = self.spec['photos'][sc['a']], self.spec['photos'][sc['b']]
            self.versus(im, d, t, a, sc.get('title', ''), sc['a'], sc['b'], pa.get('name', ''), pb.get('name', ''))
            W, H, s = self.W, self.H, self.s
        else:
            self.g_headline(im, d, t, a, b, {'kicker': sc.get('kicker', ''), 'title': sc.get('title', '')})

    def g_bars(self, im, d, t, a, b, sc):
        """3D columns for a comparison (values exactly as in the story)."""
        x0, y0, x1, y1 = self.box
        W, H, s, V = self.W, self.H, self.s, self.V
        al = fadein_out(t, a, b)
        self.kicker(d, x0, y0 + 10 * s, sc.get('title', ''), eo(prog(t, a, 0.4)) * al, size=44)
        items = sc.get('items', [])[:5]
        if not items:
            return
        mx = max(float(i['value']) for i in items) or 1
        n = len(items)
        if not V:
            cam = Cam((x0 + x1) / 2, y0 + 560 * s, 1000 * s, 7.5, -0.35 + 0.15 * math.sin((t - a) * 0.4), 0.28)
        else:
            cam = Cam(W / 2, y0 + 720 * s, 1150 * s, 7.6, -0.30 + 0.12 * math.sin((t - a) * 0.4), 0.30)
        gap = 1.25
        x_start = -(n - 1) * gap / 2
        items3 = []
        floor = [(-n * gap / 2 - 0.6, 0, -1.0), (n * gap / 2 + 0.6, 0, -1.0), (n * gap / 2 + 0.6, 0, 1.0), (-n * gap / 2 - 0.6, 0, 1.0)]
        items3 += [(1e6, 'poly', p[2]) for p in project_faces(cam, [(floor, (30, 50, 100), (0, 1, 0))], cull=False, alpha=int(200 * al))]
        labels = []
        for k, it in enumerate(items):
            gp = eo(prog(t, a + 0.4 + k * 0.25, 0.8))
            h_ = 2.1 * float(it['value']) / mx * gp
            if h_ < 0.02:
                continue
            x = x_start + k * gap
            col = RED if it.get('hi') else ((70, 120, 220) if k % 2 else (90, 150, 240))
            items3 += project_faces(cam, box3(x - 0.42, x + 0.42, 0, h_, -0.42, 0.42, col), alpha=int(255 * al))
            top = cam.P((x, h_ + 0.25, 0))
            base = cam.P((x, 0, -0.6))
            labels.append((top, base, it, gp))
        draw_items(d, items3)
        unit = sc.get('unit', '')
        for top, base, it, gp in labels:
            q = gp * al
            v = it.get('show') or f"{it['value']:,}".replace('.0', '') if isinstance(it['value'], (int, float)) else str(it['value'])
            d.text(top[:2], f"{v}{(' ' + unit) if unit else ''}", font=F('o7', 56 * s), fill=A(GOLD if it.get('hi') else WHITE, q), anchor='mb')
            d.text((base[0], base[1] + 20 * s), it['label'], font=F('h', 36 * s), fill=A(WHITE, q), anchor='mt')

    def g_map(self, im, d, t, a, b, sc):
        """3D state map; pins appear one by one; optional arcs to a destination."""
        if not self.region:
            return self.g_points(im, d, t, a, b, {'title': sc.get('title', ''), 'points': [p.get('hi', '') for p in sc.get('places', [])]})
        x0, y0, x1, y1 = self.box
        s, V = self.s, self.V
        al = fadein_out(t, a, b)
        dur = b - a
        if not V:
            cx, cy, f = x0 + 480 * s, y0 + 400 * s, 1080 * s
        else:
            cx, cy, f = (x0 + x1) / 2, y0 + 360 * s, sc.get('size', 1000) * s
        intro = eo(prog(t, a, 1.2))
        pitch = 0.2 + 0.62 * intro
        yaw = -0.30 + 0.30 * clamp((t - a) / dur) + 0.04 * math.sin(t * 0.7)
        D = 3.4
        P = self.cam(cx, cy, f, D, yaw, pitch)
        hgt = 0.15 * intro
        ga = int(45 * al)
        for i in range(-6, 7):
            v = i * 0.25
            p1, p2 = P(v, -0.02, -1.5), P(v, -0.02, 1.5)
            d.line((p1[:2], p2[:2]), fill=(120, 160, 255, ga), width=1)
            p1, p2 = P(-1.5, -0.02, v), P(1.5, -0.02, v)
            d.line((p1[:2], p2[:2]), fill=(120, 160, 255, ga), width=1)
        ring = self.map3d_geom()[0]
        pts = [self.to3(lo, la) for lo, la in ring]
        top = [P(X, hgt, Z) for X, Z in pts]
        bot = [P(X, 0, Z) for X, Z in pts]
        quads = []
        n_ = len(pts)
        for i in range(n_):
            j = (i + 1) % n_
            ex, ez = pts[j][0] - pts[i][0], pts[j][1] - pts[i][1]
            L = math.hypot(ex, ez) or 1
            nx, nz = ez / L, -ex / L
            light = 0.55 + 0.45 * max(0, (-nx * 0.5 - nz * 0.85))
            quads.append(((top[i][2] + top[j][2]) / 2, light, (top[i][:2], top[j][:2], bot[j][:2], bot[i][:2])))
        quads.sort(key=lambda q: -q[0])
        aa = int(255 * al * min(1, intro * 2))
        for _, lg, q in quads:
            d.polygon(q, fill=(int(30 * lg + 10), int(50 * lg + 14), int(110 * lg + 20), aa))
        tp = [p[:2] for p in top]
        d.polygon(tp, fill=(26, 58, 118, aa))
        d.line(tp + [tp[0]], fill=(255, 40, 60, int(70 * al)), width=int(12 * s))
        d.line(tp + [tp[0]], fill=(255, 100, 110, aa), width=max(2, int(3 * s)))
        places = []
        for pl in sc.get('places', [])[:7]:
            g = self.gaz.get(str(pl.get('en', '')).lower())
            if g:
                places.append((pl, g))
        n = len(places)
        t_pins = a + 1.0
        span = max(1.0, (dur - 3.0)) if sc.get('dest') else max(1.0, dur - 1.6)
        step = span / max(1, n)
        dest = sc.get('dest')
        dg = self.gaz.get(str(dest.get('en', '')).lower()) if dest else None
        t_route = t_pins + n * step
        if dg:
            LX, LZ = self.to3(dg[0], dg[1])
            lp = eo(prog(t, t_route, 1.4))
            for k, (pl, g) in enumerate(places):
                ts = t_pins + k * step
                if lp <= 0 or t < ts:
                    continue
                X0, Z0 = self.to3(g[0], g[1])
                seg = []
                for i in range(int(28 * lp) + 1):
                    u = i / 28
                    seg.append(P(X0 + (LX - X0) * u, hgt + 0.35 * math.sin(math.pi * u), Z0 + (LZ - Z0) * u)[:2])
                col = RED if k % 2 == 0 else GOLD
                if len(seg) > 1:
                    d.line(seg, fill=col + (int(90 * al),), width=int(14 * s))
                    d.line(seg, fill=col + (int(255 * al),), width=int(5 * s))
            if sc.get('raths'):
                cities = {str(k): (g[0], g[1], pl.get('hi', ''), 1, 0) for k, (pl, g) in enumerate(places)}
                self._rath_t0 = t_route + 0.3
                self.map_raths_rel(d, P, D, yaw, pitch, hgt, t, al, cities, (dg[0], dg[1]), self.to3, t_route + 0.3, max(1.5, b - t_route - 0.8))
            lq = eo(prog(t, t_route + 1.0, 0.6)) * al
            if lq > 0:
                b0 = P(LX, hgt, LZ); tt = P(LX, hgt + 0.42 * lq, LZ)
                d.line((b0[:2], tt[:2]), fill=A(WHITE, lq), width=int(6 * s))
                r = 24 * s * (1 + 0.12 * math.sin(t * 5))
                self.star(d, tt[:2], r, A(WHITE, lq))
                fl = F('h', 38 * s)
                lab = dest.get('label') or dest.get('hi', '')
                lw = tw(lab, fl) + 30 * s
                bx = (tt[0] - lw / 2, tt[1] - 96 * s, tt[0] + lw / 2, tt[1] - 40 * s)
                rrect(d, bx, 8 * s, (255, 255, 255, int(240 * lq)))
                d.text(((bx[0] + bx[2]) / 2, (bx[1] + bx[3]) / 2), lab, font=fl, fill=A(INK, lq), anchor='mm')
        order = sorted(enumerate(places), key=lambda kv: -P(*((lambda xz: (xz[0], 0, xz[1]))(self.to3(kv[1][1][0], kv[1][1][1]))))[2])
        for k, (pl, g) in order:
            ts = t_pins + k * step
            if t < ts:
                continue
            X, Z = self.to3(g[0], g[1])
            q = eo(prog(t, ts, 0.5)) * al
            col = RED if k % 2 == 0 else GOLD
            b0 = P(X, hgt, Z); tp_ = P(X, hgt + 0.22 * q, Z)
            pulse = (t - ts) % 1.4 / 1.4
            rx = (16 + 46 * pulse) * s
            d.ellipse((b0[0] - rx, b0[1] - rx * 0.45, b0[0] + rx, b0[1] + rx * 0.45), outline=col + (int(200 * (1 - pulse) * q),), width=int(3 * s))
            d.line((b0[:2], tp_[:2]), fill=col + (int(255 * q),), width=int(6 * s))
            r = 14 * s
            d.ellipse((tp_[0] - r, tp_[1] - r, tp_[0] + r, tp_[1] + r), fill=A(WHITE, q))
            d.ellipse((tp_[0] - r * 0.6, tp_[1] - r * 0.6, tp_[0] + r * 0.6, tp_[1] + r * 0.6), fill=A(col, q))
            fl = F('h', 36 * s)
            nm = pl.get('hi', '')
            lw = tw(nm, fl) + 24 * s
            lx = tp_[0] - lw / 2 if k % 2 == 0 else tp_[0] + 8 * s
            ly = tp_[1] - 70 * s
            rrect(d, (lx, ly, lx + lw, ly + 50 * s), 6 * s, col + (int(240 * q),))
            d.text((lx + lw / 2, ly + 25 * s), nm, font=fl, fill=A(WHITE if col == RED else INK, q), anchor='mm')
        # side panel: one line per pin, filled in as the pins appear
        if sc.get('side', True):
            self.map_side(d, t, a, b, al, places, t_pins, step, sc)

    def map_side(self, d, t, a, b, al, places, t_pins, step, sc):
        x0, y0, x1, y1 = self.box
        s, V = self.s, self.V
        if V:
            px, py, pw = x0 + 10 * s, y0 + 760 * s, x1 - x0 - 20 * s
            rowh, fs = 56 * s, 32
        else:
            px, py, pw = x0 + 1080 * s, y0 + 10 * s, x1 - (x0 + 1080 * s)
            rowh, fs = 64 * s, 34
        hd = sc.get('title', '')
        if hd:
            q = eo(prog(t, a + 0.4, 0.4)) * al
            d.rectangle((px, py, px + pw, py + rowh), fill=A(RED, q))
            d.text((px + 20 * s, py + rowh / 2), hd, font=F('h', (fs + 4) * s), fill=A(WHITE, q), anchor='lm')
        yy = py + rowh + 8 * s
        for k, (pl, g) in enumerate(places):
            q = eo(prog(t, t_pins + k * step, 0.4)) * al
            if q <= 0.01:
                continue
            d.rectangle((px, yy, px + pw, yy + rowh - 6 * s), fill=(255, 255, 255, int(28 * q)))
            d.text((px + 20 * s, yy + (rowh - 6 * s) / 2), pl.get('hi', ''), font=F('h', fs * s), fill=A(WHITE, q), anchor='lm')
            if pl.get('note'):
                d.text((px + pw - 20 * s, yy + (rowh - 6 * s) / 2), pl['note'], font=F('b', (fs - 6) * s), fill=A(GREY, q), anchor='rm')
            yy += rowh

    def map_raths_rel(self, d, P, D, yaw, pitch, hgt, t, al, cities, lko, to3, t0, dur):
        mc = yatra3d.MapCam(P, D, yaw, pitch)
        LX, LZ = to3(*lko)
        items = []
        ur = clamp((t - t0) / dur)
        ur = ur * ur * (3 - 2 * ur)
        if t < t0:
            return
        for k, (lon, lat, nm, g, ts) in cities.items():
            X0, Z0 = to3(lon, lat)
            uu = 0.04 + 0.86 * ur
            X = X0 + (LX - X0) * uu; Z = Z0 + (LZ - Z0) * uu
            Y = hgt + 0.35 * math.sin(math.pi * uu)
            th = math.atan2(LZ - Z0, LX - X0)
            items += project_faces(mc, yatra3d.place(yatra3d.rath_mesh(t), 0.065, th, (X, Y + 0.01, Z)), clip=False, alpha=int(255 * al))
        draw_items(d, items)

    def full(self, im, layer, al):
        if al >= 0.999:
            im.paste(layer, (0, 0))
        elif al > 0.001:
            im.paste(layer, (0, 0), Image.new('L', layer.size, int(255 * al)))

    def overlay_block(self, d, t, a, b, sc):
        x0, y0, x1, y1 = self.box
        s, V = self.s, self.V
        al = fadein_out(t, a, b)
        px, py = x0 + 10 * s, y0 + (20 if not V else 10) * s
        k = sc.get('kicker')
        if k:
            p = eo(prog(t, a + 0.25, 0.5)) * al
            fd = F('h', 46 * s)
            w1 = tw(k, fd) + 40 * s
            d.rectangle((px, py, px + w1 * eo(p), py + 76 * s), fill=A(RED, p))
            if p > 0.4:
                d.text((px + w1 / 2, py + 38 * s), k, font=fd, fill=A(WHITE, p), anchor='mm')
            py += 100 * s
        title = sc.get('title')
        if title:
            p2 = eo(prog(t, a + 0.7, 0.5)) * al
            ft = F('h', 60 * s)
            lines = wrap(title, ft, 560 * s)[:3]
            hgt = len(lines) * ft.size * 1.3 + 40 * s
            d.rounded_rectangle((px, py, px + 620 * s, py + hgt), 16 * s, fill=(8, 16, 34, int(190 * p2)))
            for i, ln in enumerate(lines):
                d.text((px + 30 * s, py + 20 * s + i * ft.size * 1.3), ln, font=ft, fill=A(WHITE, p2), anchor='la')
            py += hgt + 20 * s
        sub = sc.get('sub')
        if sub:
            p3 = eo(prog(t, a + 1.6, 0.5)) * al
            fs = F('b', 38 * s)
            d.rounded_rectangle((px, py, px + 620 * s, py + 90 * s), 14 * s, fill=(8, 16, 34, int(190 * p3)))
            d.text((px + 30 * s, py + 45 * s), sub, font=fs, fill=A(GOLD, p3), anchor='lm')

    def g_street(self, im, d, t, a, b, sc):
        self._banner_text = sc.get('banner', 'जन आशीर्वाद यात्रा')
        lay = self.street_layer(t, a, b)
        self.full(im, lay, min(1.0, (t - a) / 0.25, (b - t) / 0.25))
        self.overlay_block(d, t, a, b, sc)

    def g_stage(self, im, d, t, a, b, sc):
        orig = self.banner_tex
        ban, sub = sc.get('banner', ''), sc.get('banner_sub', '')
        self.banner_tex = lambda txt, s2, w=900, h=230, bg=(150, 18, 30): orig(ban if s2 else txt, sub if s2 else '', w, h, bg)
        lay = self.stage_layer(t, a, b)
        self.banner_tex = orig
        self.full(im, lay, min(1.0, (t - a) / 0.25, (b - t) / 0.25))
        if sc.get('items'):
            self.timeline_chips(d, t, a, b, sc)
        else:
            self.overlay_block(d, t, a, b, sc)

    def timeline_chips(self, d, t, a, b, sc):
        x0, y0, x1, y1 = self.box
        s, V = self.s, self.V
        al = fadein_out(t, a, b)
        self.kicker(d, x0, y0 + 10 * s, sc.get('kicker', 'आगे क्या'), eo(prog(t, a, 0.4)) * al, size=44)
        items = sc['items'][:3]
        p = eio(prog(t, a + 0.3, max(1.0, b - a - 1.2)))
        k = 1.0 if not V else 1.5
        fd, fl = F('h', 40 * k * s), F('b', 34 * k * s)
        n = len(items)
        if not V:
            cw = (x1 - x0 - 60 * s) / 3
            pos = [(x0 + i * (cw + 30 * s), y0 + 90 * s) for i in range(n)]
        else:
            cw = x1 - x0 - 20 * s
            pos = [(x0 + 10 * s, y0 + 100 * s + i * 190 * s) for i in range(n)]
        for i, it in enumerate(items):
            q = eo((p - i / max(1, n) + 0.05) / 0.15) * al
            if q <= 0.01:
                continue
            x, y = pos[i]
            last = i == n - 1
            d.rounded_rectangle((x, y, x + cw, y + 110 * k * s), 14 * s, fill=(8, 16, 34, int(200 * q)))
            d.rectangle((x, y, x + 12 * s, y + 110 * k * s), fill=A(GOLD if last else RED, q))
            d.text((x + 36 * s, y + 34 * k * s), it.get('date', ''), font=fd, fill=A(GOLD if last else WHITE, q), anchor='lm')
            txt = it.get('text', '')
            while tw(txt, fl) > cw - 60 * s and len(txt) > 4:
                txt = txt[:-2]
            d.text((x + 36 * s, y + 80 * k * s), txt, font=fl, fill=A(WHITE, q), anchor='lm')

    def g_timeline(self, im, d, t, a, b, sc):
        self.low_map(im, d, t, a, b, self.box[1] + (120 + 190 * len(sc['items'][:3])) * self.s)
        self.timeline_chips(d, t, a, b, sc)

    def g_poll(self, im, d, t, a, b, sc):
        W, H, s, V = self.W, self.H, self.s, self.V
        x0, y0, x1, y1 = self.box
        al = fadein_out(t, a, b, fo=0.2)
        cx = (x0 + x1) / 2
        dur = b - a
        self.kicker(d, x0, y0 + 10 * s, 'आपकी राय', eo(prog(t, a, 0.4)) * al, size=44)
        fq = F('h', (76 if not V else 62) * s)
        lines = [l for seg in sc.get('question', '').split('|') for l in wrap(seg, fq, x1 - x0 - 40 * s)][:3]
        for i, ln in enumerate(lines):
            q = eo(prog(t, a + 0.2 + i * 0.25, 0.4)) * al
            d.text((cx, y0 + (130 if not V else 190) * s + i * fq.size * 1.25), ln, font=fq, fill=A(WHITE, q), anchor='mm')
        yb = y0 + (150 + len(lines) * 95 if not V else 220 + len(lines) * 80) * s
        opts = sc.get('options', ['हां', 'नहीं'])[:2]
        bw, bh = (300 if not V else 260) * s, 110 * s
        for i, lab in enumerate(opts):
            col = GOLD if i == 0 else RED
            q = eo(prog(t, a + 0.9 + i * 0.2, 0.35)) * al
            bx = cx - bw - 30 * s if i == 0 else cx + 30 * s
            pulse = 1 + 0.04 * math.sin(t * 6 + i * 2)
            rrect(d, (bx, yb, bx + bw * pulse, yb + bh), 55 * s, A(col, q))
            d.text((bx + bw * pulse / 2, yb + bh / 2), lab, font=F('h', 60 * s), fill=A(WHITE if col == RED else INK, q), anchor='mm')
        tc = a + min(2.4, dur * 0.35)
        q = eo(prog(t, tc, 0.4)) * al
        yc = yb + bh + (50 if not V else 80) * s
        if q > 0:
            lab = 'अपनी राय कमेंट में लिखिए'
            fl = F('h', (50 if not V else 42) * s)
            lw = tw(lab, fl) + 110 * s
            bx = cx - lw / 2
            rrect(d, (bx, yc, bx + lw, yc + 90 * s), 20 * s, (255, 255, 255, int(235 * q)))
            ix, iy = bx + 30 * s, yc + 22 * s
            d.rounded_rectangle((ix, iy, ix + 50 * s, iy + 36 * s), 8 * s, fill=A(RED, q))
            d.polygon([(ix + 10 * s, iy + 36 * s), (ix + 22 * s, iy + 36 * s), (ix + 8 * s, iy + 50 * s)], fill=A(RED, q))
            d.text((bx + 95 * s, yc + 45 * s), lab, font=fl, fill=A(INK, q), anchor='lm')
        ts = a + min(4.2, dur * 0.6)
        q = eo(prog(t, ts, 0.4)) * al
        if q > 0:
            ys = yc + (125 if not V else 120) * s
            clicked = t > ts + 1.2
            lab = 'सब्सक्राइब्ड' if clicked else 'सब्सक्राइब करें'
            col = (90, 96, 110) if clicked else RED
            fl = F('h', 54 * s)
            lw = tw('सब्सक्राइब करें', fl) + 120 * s
            bx = cx - lw / 2 - 50 * s
            press = 1 - 0.06 * math.exp(-((t - (ts + 1.15)) / 0.08) ** 2)
            rrect(d, (bx, ys, bx + lw * press, ys + 100 * s), 16 * s, A(col, q))
            d.text((bx + lw * press / 2, ys + 50 * s), lab, font=fl, fill=A(WHITE, q), anchor='mm')
            bxl = bx + lw + 50 * s
            sw = math.sin((t - ts - 1.5) * 18) * 18 * math.exp(-max(0, t - ts - 1.5) * 2) if t > ts + 1.5 else 0
            self.bell(d, bxl + 40 * s, ys + 50 * s, 38 * s, sw, A(WHITE, q))
            if ts + 0.5 < t < ts + 2.1:
                cp = eo(prog(t, ts + 0.5, 0.6))
                mx = bx + lw * 0.7 + (1 - cp) * 200 * s
                my = ys + 70 * s + (1 - cp) * 150 * s
                d.polygon([(mx, my), (mx, my + 50 * s), (mx + 14 * s, my + 38 * s), (mx + 34 * s, my + 36 * s)], fill=A(WHITE, q), outline=A(INK, q))

    def g_end(self, im, d, t, a, b, sc):
        self.sc_end(im, d, t, a, b)


def main():
    spec = json.load(open(sys.argv[1]))
    W, H, f0, f1, out = int(sys.argv[2]), int(sys.argv[3]), int(sys.argv[4]), int(sys.argv[5]), sys.argv[6]
    r = Pkg(spec, W, H)
    if out.endswith('.png'):
        r.frame(f0 / FPS).save(out); return
    if out == 'total':
        print(r.total); return
    if out == 'timeline':
        print(json.dumps({'total': r.total, 'scenes': [[n, a, b, 'sting' if n == 'sting' else spec['scenes'][n]['type']] for n, a, b in r.timeline]})); return
    p = subprocess.Popen(['ffmpeg', '-y', '-loglevel', 'error', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', f'{W}x{H}', '-r', str(FPS), '-i', '-',
                          '-c:v', 'libx264', '-preset', 'medium', '-crf', '19', '-pix_fmt', 'yuv420p', out], stdin=subprocess.PIPE)
    for fi in range(f0, min(f1, int(r.total * FPS))):
        p.stdin.write(r.frame(fi / FPS).tobytes())
    p.stdin.close(); p.wait()


if __name__ == '__main__':
    main()
