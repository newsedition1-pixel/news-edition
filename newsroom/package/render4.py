#!/usr/bin/env python3
"""NewsEdition news package renderer: Jan Aashirwad Yatra (25 Dec 2026).
All graphics drawn in code. Usage: render.py W H start_frame end_frame out.mp4
"""
import sys, json, math, subprocess
import numpy as np
from PIL import Image, ImageDraw, ImageFont, ImageFilter
import os
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import yatra3d
from yatra3d import Yatra3D

FPS = 25

# Pillow ignores fill alpha in text(); draw translucent text through a mask instead
_orig_text = ImageDraw.ImageDraw.text
def _text_alpha(self, xy, text, fill=None, font=None, anchor=None, *args, **kw):
    if isinstance(fill, tuple) and len(fill) == 4 and fill[3] < 255 and getattr(self, '_image', None) is not None and self._image.mode == 'RGB':
        a = fill[3]
        if a <= 2:
            return
        bb = self.textbbox(xy, text, font=font, anchor=anchor)
        w, h = int(bb[2] - bb[0]) + 6, int(bb[3] - bb[1]) + 6
        if w <= 0 or h <= 0:
            return
        m = Image.new('L', (w, h), 0)
        ImageDraw.Draw(m).text((xy[0] - bb[0] + 3, xy[1] - bb[1] + 3), text, font=font, fill=a, anchor=anchor)
        self._image.paste(Image.new('RGB', (w, h), fill[:3]), (int(bb[0]) - 3, int(bb[1]) - 3), m)
        return
    return _orig_text(self, xy, text, fill=fill, font=font, anchor=anchor, *args, **kw)
ImageDraw.ImageDraw.text = _text_alpha
TOTAL = 105.0
FD = os.path.join(HERE, 'fonts') + '/'
RED = (205, 18, 38)
DRED = (140, 8, 22)
GOLD = (245, 178, 30)
NAVY = (8, 16, 34)
NAVY2 = (14, 30, 62)
WHITE = (255, 255, 255)
INK = (16, 20, 30)
GREY = (170, 180, 200)

_fc = {}
def F(name, size):
    key = (name, int(size))
    if key not in _fc:
        files = {'h': 'f4.ttf', 'b': 'f3.ttf', 'n7': 'f6.ttf', 'n9': 'f7.ttf', 'n4': 'f5.ttf',
                 'i8': 'f2.ttf', 'i5': 'f1.ttf', 'o7': 'f9.ttf', 'o5': 'f8.ttf'}
        _fc[key] = ImageFont.truetype(FD + files[name], int(size))
    return _fc[key]

def clamp(x, a=0.0, b=1.0):
    return max(a, min(b, x))
def eo(x):  # ease out cubic
    x = clamp(x); return 1 - (1 - x) ** 3
def eio(x):
    x = clamp(x); return 4 * x ** 3 if x < .5 else 1 - (-2 * x + 2) ** 3 / 2
def prog(t, a, d):
    return clamp((t - a) / d)
def fadein_out(t, a, b, fi=0.35, fo=0.3):
    return min(eo((t - a) / fi), eo((b - t) / fo))

# ---------------- timeline ----------------
SCENES = [
    ('hook', 0.0, 11.15), ('sting', 11.15, 12.6), ('launch', 12.6, 17.9),
    ('map', 17.9, 45.6), ('awadh', 45.6, 54.5), ('teaser', 54.5, 58.5),
    ('quote1', 58.5, 65.2), ('quote2', 65.2, 71.2), ('versus', 71.2, 73.3),
    ('akhilesh', 73.3, 80.7), ('tiwari', 80.7, 88.3), ('next', 88.3, 92.5),
    ('poll', 92.5, 101.8), ('end', 101.8, TOTAL),
]
LOWER3 = [
    (18.07, 22.2, 'योगी आदित्यनाथ', 'मुख्यमंत्री, उत्तर प्रदेश  •  अयोध्या', 'yogi'),
    (22.46, 25.1, 'रेखा गुप्ता', 'मुख्यमंत्री, दिल्ली  •  मथुरा', 'rekha'),
    (25.16, 29.7, 'देवेंद्र फडणवीस', 'भाजपा नेता  •  वाराणसी', 'fadnavis'),
    (35.08, 41.4, 'पंकज चौधरी', 'प्रदेश अध्यक्ष, भाजपा उत्तर प्रदेश', None),
]
def strap_for(t):
    if t < 45.6:
        return ('2027 की तैयारी', 'भाजपा की जन आशीर्वाद यात्रा शुरू')
    if t < 54.5:
        return ('जन आशीर्वाद यात्रा', '6 यात्राएं, 7 जनवरी को लखनऊ में समापन')
    if t < 71.2:
        return ('अयोध्या से', 'योगी बोले: 2027 का वर्ष महत्वपूर्ण')
    if t < 88.3:
        return ('सियासी हलचल', 'यात्रा के बीच विपक्ष के दावे')
    if t < 92.5:
        return ('आगे क्या', '7 जनवरी को लखनऊ पहुंचेंगी छहों यात्राएं')
    return ('आपकी राय', 'क्या यात्रा से भाजपा को फायदा होगा?')
TICKER = ('अयोध्या, मथुरा और वाराणसी से आज जन आशीर्वाद यात्रा शुरू     •     '
          'सहारनपुर, झांसी और गोरखपुर से कल निकलेंगी तीन और यात्राएं     •     '
          '7 जनवरी को लखनऊ में होगा समापन     •     '
          'प्रस्तावित कार्यक्रम: अवध क्षेत्र की 62 विधानसभा सीटों से गुज़रेगी यात्रा     •     '
          'कांग्रेस सांसद प्रमोद तिवारी: सपा और कांग्रेस का गठबंधन होगा     •     ')

CITIES = {  # lon, lat, name, date-group
    'ayodhya': (82.20, 26.79, 'अयोध्या', 1, 18.07),
    'mathura': (77.67, 27.49, 'मथुरा', 1, 22.46),
    'varanasi': (82.97, 25.32, 'वाराणसी', 1, 25.16),
    'saharanpur': (77.55, 29.97, 'सहारनपुर', 2, 30.32),
    'jhansi': (78.57, 25.45, 'झांसी', 2, 31.08),
    'gorakhpur': (83.37, 26.76, 'गोरखपुर', 2, 31.75),
}
LKO = (80.95, 26.85)

# ---------------- helpers ----------------
def tw(text, font):
    b = font.getbbox(text)
    return b[2] - b[0]

def text(d, xy, s, font, fill, anchor='la', shadow=None):
    if shadow:
        d.text((xy[0] + shadow, xy[1] + shadow), s, font=font, fill=(0, 0, 0, 120), anchor=anchor)
    d.text(xy, s, font=font, fill=fill, anchor=anchor)

def wrap(s, font, maxw):
    words, lines, cur = s.split(' '), [], ''
    for w in words:
        test = (cur + ' ' + w).strip()
        if tw(test, font) <= maxw or not cur:
            cur = test
        else:
            lines.append(cur); cur = w
    if cur:
        lines.append(cur)
    return lines

def A(c, a):
    return (c[0], c[1], c[2], max(1, int(255 * clamp(a))))

def rrect(d, box, r, fill):
    d.rounded_rectangle(box, r, fill=fill)

yatra3d.F = F

class R(Yatra3D):
    def __init__(self, W, H):
        self.W, self.H, self.V = W, H, H > W
        self.s = W / 1920 if not self.V else W / 1080
        V = self.V
        # content box
        if V:
            self.box = (60, 320, W - 60, 1340)
        else:
            self.box = (90, 150, W - 90, 820)
        self.bg = self.make_bg()
        self.ticker_img = self.make_ticker()
        self.geom = json.load(open(os.path.join(HERE, 'geo', 'up.json')))
        self.map_cache = None
        self.load_photos()

    # ----- static layers -----
    def make_bg(self):
        W, H = self.W, self.H
        y, x = np.mgrid[0:H, 0:W].astype(np.float32)
        cx, cy = W * 0.55, H * 0.35
        r = np.sqrt(((x - cx) / W) ** 2 + ((y - cy) / H) ** 2)
        k = np.clip(1 - r * 1.35, 0, 1)[..., None]
        base = np.array(NAVY, np.float32)
        hi = np.array((22, 48, 98), np.float32)
        img = base * (1 - k) + hi * k
        # faint dot grid
        g = int(36 * self.s) or 1
        mask = ((x.astype(int) % g == 0) & (y.astype(int) % g == 0))
        img[mask] += 18
        # vignette
        v = np.clip(1 - (((x - W / 2) / W) ** 2 + ((y - H / 2) / H) ** 2) * 1.1, 0.55, 1)[..., None]
        img = np.clip(img * v, 0, 255).astype(np.uint8)
        return Image.fromarray(img, 'RGB')

    def make_ticker(self):
        s = self.s
        f = F('b', 34 * s if not self.V else 36 * s)
        txt = TICKER * 3
        w = tw(txt, f) + 50
        h = int(64 * s)
        im = Image.new('RGBA', (w, h), (0, 0, 0, 0))
        d = ImageDraw.Draw(im)
        d.text((0, h // 2), txt, font=f, fill=WHITE, anchor='lm')
        self.ticker_period = tw(TICKER, f)
        return im

    def make_map(self, bw, bh):
        ring = self.geom['coordinates'][0]
        lons = [p[0] for p in ring]; lats = [p[1] for p in ring]
        lo0, lo1, la0, la1 = min(lons), max(lons), min(lats), max(lats)
        kx = math.cos(math.radians(27.0))
        mw, mh = (lo1 - lo0) * kx, (la1 - la0)
        sc = min(bw / mw, bh / mh) * 0.92
        ox = (bw - mw * sc) / 2; oy = (bh - mh * sc) / 2
        def P(lon, lat):
            return (ox + (lon - lo0) * kx * sc, oy + (la1 - lat) * sc)
        pts = [P(*p) for p in ring]
        pad = 40
        im = Image.new('RGBA', (bw + 2 * pad, bh + 2 * pad), (0, 0, 0, 0))
        pts2 = [(x + pad, y + pad) for x, y in pts]
        glow = Image.new('RGBA', im.size, (0, 0, 0, 0))
        gd = ImageDraw.Draw(glow)
        gd.line(pts2 + [pts2[0]], fill=(255, 40, 60, 255), width=int(10 * self.s) or 2)
        glow = glow.filter(ImageFilter.GaussianBlur(14 * self.s))
        d = ImageDraw.Draw(im)
        d.polygon(pts2, fill=(24, 52, 104, 235))
        # inner hatch for texture
        im.alpha_composite(glow)
        d = ImageDraw.Draw(im)
        d.line(pts2 + [pts2[0]], fill=(255, 90, 100, 255), width=max(2, int(3 * self.s)), joint='curve')
        self.P = lambda lon, lat: (P(lon, lat)[0] + pad, P(lon, lat)[1] + pad)
        self.map_pad = pad
        return im

    # ----- persistent chrome -----
    def wordmark(self, d, x, y, h, a=1.0):
        f = F('i8', h * 0.62)
        t1, t2 = 'NEWS', 'EDITION'
        w1, w2 = tw(t1, f) + h * 0.5, tw(t2, f) + h * 0.5
        d.rectangle((x, y, x + w1, y + h), fill=A(RED, a))
        d.rectangle((x + w1, y, x + w1 + w2, y + h), fill=A(WHITE, a))
        d.text((x + w1 / 2, y + h / 2), t1, font=f, fill=A(WHITE, a), anchor='mm')
        d.text((x + w1 + w2 / 2, y + h / 2), t2, font=f, fill=A(INK, a), anchor='mm')
        return w1 + w2

    def chrome(self, im, d, t):
        W, H, s, V = self.W, self.H, self.s, self.V
        if t > 101.9 or (11.15 <= t < 12.6):
            return
        a = min(eo((t - 0.0) / 0.3), eo((101.9 - t) / 0.4))
        full = t >= 12.6
        fa = a * eo((t - 12.6) / 0.5) if full else 0
        # logo bug
        h = 46 * s if not V else 50 * s
        f = F('i8', h * 0.62)
        wl = tw('NEWS', f) + h * 0.5 + tw('EDITION', f) + h * 0.5
        top = 50 * s if not V else 140 * s
        self.wordmark(d, W - 50 * s - wl, top, h, a)
        # tag + date (top-left)
        ft = F('n7', 26 * s)
        tag = 'बड़ी ख़बर'
        tx = 50 * s
        pw = tw(tag, ft) + 34 * s
        blink = 0.75 + 0.25 * math.sin(t * 6)
        d.rectangle((tx, top, tx + pw, top + h), fill=A(RED, a))
        d.ellipse((tx + 12 * s, top + h / 2 - 5 * s, tx + 22 * s, top + h / 2 + 5 * s), fill=A(WHITE, a * blink))
        d.text((tx + 30 * s, top + h / 2), tag, font=ft, fill=A(WHITE, a), anchor='lm')
        fd = F('b', 26 * s)
        d.rectangle((tx + pw, top, tx + pw + tw('25 दिसंबर 2026', fd) + 30 * s, top + h), fill=(0, 0, 0, int(140 * a)))
        d.text((tx + pw + 15 * s, top + h / 2), '25 दिसंबर 2026', font=fd, fill=A(WHITE, a), anchor='lm')

        if not full:
            return
        a = fa
        # strap / lower-third
        if V:
            sy = 1385 * s; sx0, sx1 = 40 * s, W - 40 * s
        else:
            sy = H - 230 * s; sx0, sx1 = 90 * s, W - 90 * s
        l3 = None
        for (a0, a1, nm, ti, ph) in LOWER3:
            if a0 <= t <= a1:
                l3 = (a0, a1, nm, ti, ph)
        sa = a
        if l3:
            a0, a1, nm, ti, ph = l3
            p = eo((t - a0) / 0.4) * eo((a1 - t) / 0.3)
            self.lower_third(im, d, sx0, sy, sx1, nm, ti, p, ph, t - a0)
            sa = a * (1 - p)
        if sa > 0.01 and t < 92.5:
            lab, hd = strap_for(t)
            self.strap(d, sx0, sy, sx1, lab, hd, sa, t)
        # ticker
        th = int(64 * s)
        ty = H - th - (0 if not V else 420 * s)
        if V:
            ty = int(1560 * s)
        fb = F('n7', 28 * s)
        boxw = tw('न्यूज़ एडिशन', fb) + 40 * s
        d.rectangle((0, ty, W, ty + th), fill=(4, 10, 24, int(235 * a)))
        d.rectangle((0, ty, W, ty + max(2, int(3 * s))), fill=A(RED, a))
        off = int(((t - 12.6) * 150 * s) % self.ticker_period)
        strip = self.ticker_img.crop((off, 0, off + W, th))
        if a < 1:
            al = strip.getchannel('A').point(lambda v: int(v * a))
            strip.putalpha(al)
        im.paste(strip, (int(boxw + 10 * s), ty), strip)
        d.rectangle((0, ty, boxw, ty + th), fill=A(RED, a))
        d.text((boxw / 2, ty + th / 2), 'न्यूज़ एडिशन', font=fb, fill=A(WHITE, a), anchor='mm')

    def strap(self, d, x0, y, x1, lab, hd, a, t):
        s = self.s
        fl = F('n7', 28 * s)
        fh = F('h', (54 if not self.V else 46) * s)
        lw = tw(lab, fl) + 40 * s
        lh = 46 * s
        d.rectangle((x0, y, x0 + lw, y + lh), fill=A(RED, a))
        d.text((x0 + 20 * s, y + lh / 2), lab, font=fl, fill=A(WHITE, a), anchor='lm')
        y2 = y + lh
        bh = 86 * s
        maxw = x1 - x0 - 60 * s
        f = fh
        while tw(hd, f) > maxw and f.size > 20:
            f = F('h', f.size - 2)
        d.rectangle((x0, y2, x1, y2 + bh), fill=A(WHITE, a))
        d.rectangle((x0, y2, x0 + 12 * s, y2 + bh), fill=A(RED, a))
        d.text((x0 + 36 * s, y2 + bh / 2 + 2 * s), hd, font=f, fill=A(INK, a), anchor='lm')

    def lower_third(self, im, d, x0, y, x1, nm, ti, p, ph, dt):
        s = self.s
        fn = F('h', (52 if not self.V else 46) * s)
        ft = F('b', (30 if not self.V else 28) * s)
        bh = 86 * s
        y2 = y + 46 * s
        pw = 0
        if ph:
            pw = 150 * s
            r = eo(p)
            cx, cy = x0 + pw / 2, y2 + bh / 2 + 6 * s
            rad = 74 * s * (0.6 + 0.4 * r)
            d.ellipse((cx - rad - 6 * s, cy - rad - 6 * s, cx + rad + 6 * s, cy + rad + 6 * s), fill=A(RED, p))
            self.photo_circle(im, ph, (cx, cy), rad, p, zoom=1.0 + 0.04 * clamp(dt / 4))
        xx = x0 + pw + (10 * s if ph else 0)
        w = max(tw(nm, fn), tw(ti, ft)) + 90 * s
        w = min(w, x1 - xx)
        cw = w * eo(p)
        d.rectangle((xx, y2, xx + cw, y2 + bh), fill=(255, 255, 255, int(250 * p)))
        d.rectangle((xx, y2, xx + 12 * s, y2 + bh), fill=A(GOLD, p))
        d.rectangle((xx, y2 + bh, xx + cw * 0.85, y2 + bh + 44 * s), fill=A(RED, p))
        if p > 0.3:
            ap = (p - 0.3) / 0.7
            d.text((xx + 36 * s, y2 + bh / 2 + 2 * s), nm, font=fn, fill=A(INK, ap), anchor='lm')
            d.text((xx + 36 * s, y2 + bh + 22 * s), ti, font=ft, fill=A(WHITE, ap), anchor='lm')
            if ph and ph in self.CREDIT:
                d.text((x0 + pw / 2, y2 + bh + 68 * s), self.CREDIT[ph], font=F('b', 18 * s), fill=A(GREY, ap), anchor='mm')

    CREDIT = {}  # v4: no on-screen photo credit (credits go in the YouTube description)

    # ----- photos (licensed, from Wikimedia Commons; GODL-India / CC BY) -----
    def load_photos(self):
        self.photos = {}
        crops = {'yogi': None, 'rekha': None, 'akhilesh': None, 'fadnavis': (0, 0, 321, 360)}
        for k, c in crops.items():
            im = Image.open(f'/tmp/pkg/photos/{k}.png').convert('RGB')
            if c:
                im = im.crop(c)
            self.photos[k] = im

    def photo_fit(self, k, w, h, zoom=1.0, focus_y=0.35):
        src = self.photos[k]
        sw, sh = src.size
        sc = max(w / sw, h / sh) * zoom
        nw, nh = int(sw * sc) + 1, int(sh * sc) + 1
        im = src.resize((nw, nh), Image.LANCZOS)
        ox = (nw - w) // 2
        oy = int(clamp((nh - h) * focus_y, 0, max(0, nh - h)))
        return im.crop((ox, oy, ox + int(w), oy + int(h)))

    def photo_card(self, im, d, k, box, a, zoom=1.0, border=RED, radius=18):
        x0, y0, x1, y1 = [int(v) for v in box]
        w, h = x1 - x0, y1 - y0
        if a <= 0.01 or w < 4 or h < 4:
            return
        ph = self.photo_fit(k, w, h, zoom)
        m = Image.new('L', (w, h), 0)
        ImageDraw.Draw(m).rounded_rectangle((0, 0, w - 1, h - 1), int(radius * self.s), fill=int(255 * a))
        bw = int(8 * self.s)
        d.rounded_rectangle((x0 - bw, y0 - bw, x1 + bw, y1 + bw), int((radius + 6) * self.s), fill=A(border, a))
        im.paste(ph, (x0, y0), m)
        # bottom gradient for legibility
        g = Image.new('RGBA', (w, h // 3), (0, 0, 0, 0))
        gd = ImageDraw.Draw(g)
        for i in range(h // 3):
            gd.line([(0, i), (w, i)], fill=(0, 0, 0, int(150 * a * i / (h / 3))))
        im.paste(g, (x0, y1 - h // 3), g)
        cr = self.CREDIT.get(k)
        if cr and w > 200 * self.s:
            fc = F('b', 20 * self.s)
            cw = tw(cr, fc) + 16 * self.s
            d.rectangle((x0 + 10 * self.s, y0 + 10 * self.s, x0 + 10 * self.s + cw, y0 + 40 * self.s), fill=(0, 0, 0, int(150 * a)))
            d.text((x0 + 18 * self.s, y0 + 25 * self.s), cr, font=fc, fill=(255, 255, 255, max(1, int(230 * a))), anchor='lm')

    def photo_circle(self, im, k, c, r, a, zoom=1.0):
        size = int(2 * r)
        if size < 4 or a <= 0.01:
            return
        ph = self.photo_fit(k, size, size, zoom, focus_y=0.15)
        m = Image.new('L', (size, size), 0)
        ImageDraw.Draw(m).ellipse((0, 0, size - 1, size - 1), fill=int(255 * a))
        im.paste(ph, (int(c[0] - r), int(c[1] - r)), m)
    # ----- animated background light -----
    def beams(self, d, t):
        W, H = self.W, self.H
        for i, (sp, wd, al) in enumerate([(40, 260, 14), (-25, 180, 10), (60, 120, 12)]):
            x = ((t * sp + i * 700) % (W + 1200)) - 600
            w = wd * self.s
            d.polygon([(x, 0), (x + w, 0), (x + w - H * 0.5, H), (x - H * 0.5, H)], fill=(120, 160, 255, al))

    def wipe(self, d, t):
        # red diagonal wipe around scene boundaries
        W, H = self.W, self.H
        for (_, a, _) in SCENES[1:]:
            if a - 0.25 <= t <= a + 0.25:
                p = (t - (a - 0.25)) / 0.5
                x = -W * 0.4 + p * W * 1.8
                k = H * 0.35
                d.polygon([(x - 160 * self.s, 0), (x, 0), (x - k, H), (x - k - 160 * self.s, H)], fill=(205, 18, 38, 230))
                d.polygon([(x - 200 * self.s, 0), (x - 170 * self.s, 0), (x - k - 170 * self.s, H), (x - k - 200 * self.s, H)], fill=(245, 178, 30, 200))

    # ---------------- scenes ----------------
    def scene(self, im, d, t):
        for name, a, b in SCENES:
            if a <= t < b:
                getattr(self, 'sc_' + name)(im, d, t, a, b)
                return

    def _sting_old(self, im, d, t):
        W, H, s = self.W, self.H, self.s
        # red bars sweeping
        for i in range(5):
            p = eo((t - i * 0.08) / 0.7)
            y0 = H * (0.18 + i * 0.15)
            hgt = H * 0.09
            x = -W + p * W * 2.2
            col = RED if i % 2 == 0 else DRED
            d.polygon([(x, y0), (x + W, y0), (x + W - 80 * s, y0 + hgt), (x - 80 * s, y0 + hgt)], fill=col + (int(200 * (1 - prog(t, 1.0, 0.6))),))
        # logo N box slam
        p = eo(prog(t, 0.55, 0.45))
        sz = 260 * s * (1.6 - 0.6 * p)
        cx, cy = W / 2, H * 0.42
        if t > 0.55:
            al = p * (1 - prog(t, 3.2, 0.4))
            d.rectangle((cx - sz / 2, cy - sz / 2, cx + sz / 2, cy + sz / 2), fill=A(RED, al))
            fN = F('n9', sz * 0.55)
            d.text((cx, cy - sz * 0.08), 'N', font=F('i8', sz * 0.55), fill=A(WHITE, al), anchor='mm')
            d.rounded_rectangle((cx - sz * 0.25, cy + sz * 0.28, cx + sz * 0.25, cy + sz * 0.31), 4, fill=(255, 255, 255, int(170 * al)))
            d.rounded_rectangle((cx - sz * 0.25, cy + sz * 0.35, cx + sz * 0.1, cy + sz * 0.38), 4, fill=(255, 255, 255, int(120 * al)))
        # flash
        fl = 1 - prog(t, 1.0, 0.35) if t > 1.0 else 0
        if fl > 0:
            d.rectangle((0, 0, W, H), fill=(255, 255, 255, int(150 * fl)))
        # wordmark reveal
        if t > 1.2:
            q = eo(prog(t, 1.2, 0.5)) * (1 - prog(t, 3.2, 0.4))
            h = 70 * s
            f = F('i8', h * 0.62)
            wl = tw('NEWS', f) + h * 0.5 + tw('EDITION', f) + h * 0.5
            self.wordmark(d, cx - wl / 2, cy + 180 * s + (1 - q) * 30 * s, h, q)
        if t > 1.8:
            q = eo(prog(t, 1.8, 0.5)) * (1 - prog(t, 3.2, 0.4))
            ft = F('h', 54 * s)
            text(d, (cx, cy + 320 * s), 'बड़ी ख़बर  |  उत्तर प्रदेश', ft, A(GOLD, q), 'mm')

    def big_num(self, d, cx, cy, num, label, t0, t, col=GOLD, size=420):
        s = self.s
        p = eo(prog(t, t0, 0.35))
        rot = -1.1 * (1 - p) + 0.10 * math.sin((t - t0) * 2.2) * p
        side = (150, 90, 0) if col == GOLD else (120, 130, 160)
        self.text3d(self._im, num, size * s, (cx, cy - 60 * s), col, side, int(34 * s), rot=rot, scale=1.35 - 0.35 * p, alpha=p)
        q = eo(prog(t, t0 + 0.15, 0.3))
        self.text3d(self._im, label, 100 * s, (cx, cy + size * s * 0.46), WHITE, (140, 20, 30), int(10 * s), rot=-0.6 * (1 - q), alpha=q)

    def sc_sting(self, im, d, t, a, b):
        W, H, s = self.W, self.H, self.s
        tt = t - a
        cx, cy = W / 2, H * 0.42
        if not hasattr(self, '_logo'):
            L = Image.new('RGBA', (400, 400), RED + (255,))
            ld = ImageDraw.Draw(L)
            ld.text((200, 170), 'N', font=F('i8', 230), fill=WHITE, anchor='mm')
            ld.rounded_rectangle((100, 305, 300, 318), 6, fill=(255, 255, 255, 180))
            ld.rounded_rectangle((100, 335, 240, 348), 6, fill=(255, 255, 255, 130))
            self._logo = L
        p = eo(prog(tt, 0.0, 0.6))
        th = -2.6 * (1 - p)
        sz = 300 * s
        dep = 60 * s
        P = self.cam(cx, cy, 2.2 * sz, 2.2, th, 0.12)
        hw = 0.5
        dz = dep / sz
        fr = [P(-hw, hw, -dz / 2), P(hw, hw, -dz / 2), P(hw, -hw, -dz / 2), P(-hw, -hw, -dz / 2)]
        bk = [P(-hw, hw, dz / 2), P(hw, hw, dz / 2), P(hw, -hw, dz / 2), P(-hw, -hw, dz / 2)]
        al = 1 - prog(tt, 1.25, 0.2)
        # side faces
        for i0, i1 in [(0, 3), (1, 2), (0, 1), (3, 2)]:
            q = (fr[i0][:2], fr[i1][:2], bk[i1][:2], bk[i0][:2])
            d.polygon(q, fill=(110, 6, 18, int(255 * al)))
        facing = math.cos(th) > 0
        quad = [p_[:2] for p_ in (fr if facing else [bk[1], bk[0], bk[3], bk[2]])]
        self.paste_quad(im, self._logo, quad, al)
        fl = 1 - prog(tt, 0.6, 0.18) if tt > 0.6 else 0
        if fl > 0:
            d.rectangle((0, 0, W, H), fill=(255, 255, 255, int(140 * fl)))
        if tt > 0.55:
            q = eo(prog(tt, 0.55, 0.35)) * al
            h = 70 * s
            f = F('i8', h * 0.62)
            wl = tw('NEWS', f) + h * 0.5 + tw('EDITION', f) + h * 0.5
            self.wordmark(d, cx - wl / 2, cy + 200 * s + (1 - q) * 30 * s, h, q)
        if tt > 0.8:
            q = eo(prog(tt, 0.8, 0.3)) * al
            text(d, (cx, cy + 330 * s), 'बड़ी ख़बर  |  उत्तर प्रदेश', F('h', 54 * s), A(GOLD, q), 'mm')

    def sc_awadh(self, im, d, t, a, b):
        x0, y0, x1, y1 = self.box
        s, V = self.s, self.V
        al = fadein_out(t, a, b)
        self.kicker(d, x0, y0 + 20 * s, 'अवध क्षेत्र की यात्रा', eo(prog(t, a, 0.4)) * al, size=40)
        q = eo(prog(t, a + 0.3, 0.4)) * al
        f = F('n7', 28 * s)
        lab = 'प्रस्तावित कार्यक्रम'
        xx = x0 + tw('अवध क्षेत्र की यात्रा', F('n7', 40 * s)) + 60 * s
        if V:
            xx, yl = x0, y0 + 90 * s
        else:
            yl = y0 + 24 * s
        rrect(d, (xx, yl, xx + tw(lab, f) + 30 * s, yl + 46 * s), 23 * s, A(RED, q))
        d.text((xx + 15 * s, yl + 23 * s), lab, font=f, fill=A(WHITE, q), anchor='lm')
        if not V:
            cx, cy, f3 = x0 + 560 * s, y0 + 500 * s, 860 * s
        else:
            cx, cy, f3 = (x0 + x1) / 2, y0 + 780 * s, 700 * s
        yaw = -0.45 + 0.2 * clamp((t - a) / (b - a))
        P = self.cam(cx, cy, f3, 3.2, yaw, 0.32)
        # floor
        fl = [P(-1.6, 0, -0.6), P(1.6, 0, -0.6), P(1.6, 0, 0.6), P(-1.6, 0, 0.6)]
        d.polygon([p_[:2] for p_ in fl], fill=(255, 255, 255, int(16 * al)))
        stats = [(14, 'दिन', 50.9, WHITE), (13, 'जिले', 52.0, WHITE), (62, 'सीटें', 52.8, GOLD)]
        for i, (n, lb, ts, col) in enumerate(stats):
            gp = eio(prog(t, ts - 0.7, 0.9))
            if gp < 0.02:
                continue
            Hh = (0.25 + 0.8 * n / 62) * gp
            X = -1.0 + i * 1.0
            w2 = 0.3
            def C(x, y, z):
                return P(X + x, y, z)
            c = {k: C(*v) for k, v in {'flb': (-w2, 0, -w2), 'frb': (w2, 0, -w2), 'flt': (-w2, Hh, -w2), 'frt': (w2, Hh, -w2),
                                         'brb': (w2, 0, w2), 'brt': (w2, Hh, w2), 'blt': (-w2, Hh, w2), 'blb': (-w2, 0, w2)}.items()}
            aa = int(255 * al)
            base = RED if col == GOLD else (40, 80, 170)
            topc = GOLD if col == GOLD else (120, 160, 240)
            d.polygon([c['frb'][:2], c['brb'][:2], c['brt'][:2], c['frt'][:2]], fill=tuple(int(v * 0.6) for v in base) + (aa,))
            d.polygon([c['flb'][:2], c['frb'][:2], c['frt'][:2], c['flt'][:2]], fill=base + (aa,))
            d.polygon([c['flt'][:2], c['frt'][:2], c['brt'][:2], c['blt'][:2]], fill=topc + (aa,))
            val = int(round(n * eo(prog(t, ts - 0.7, 1.0))))
            tp = C(0, Hh + 0.12, 0)
            if gp > 0.05:
                self.text3d(im, str(val), 110 * s, (tp[0], tp[1] - 40 * s), col, (90, 60, 10) if col == GOLD else (70, 80, 110), int(12 * s), rot=0.0, alpha=al)
            bl = C(0, 0, -w2)
            d.text((bl[0], bl[1] + 40 * s), lb, font=F('h', 48 * s), fill=A(WHITE, al * eo(prog(t, ts - 0.7, 0.4))), anchor='mm')
        # km tile
        q = eo(prog(t, 53.4, 0.5)) * al
        if not V:
            kx, ky = x1 - 470 * s, y0 + 170 * s
        else:
            kx, ky = x1 - 470 * s, y0 + 170 * s
        rrect(d, (kx, ky, kx + 460 * s, ky + 200 * s), 18 * s, (255, 255, 255, int(28 * q)))
        km = int(round(1702 * eo(prog(t, 53.4, 0.9))))
        d.text((kx + 230 * s, ky + 80 * s), f'{km:,}', font=F('o7', 110 * s), fill=A(WHITE, q), anchor='mm')
        d.text((kx + 230 * s, ky + 160 * s), 'किलोमीटर (लगभग)', font=F('h', 38 * s), fill=A(GREY, q), anchor='mm')
        q2 = eo(prog(t, 52.5, 0.5)) * al
        yn = (y0 + 600 * s) if not V else (y0 + 900 * s)
        d.text((x0, yn), 'समापन: 7 जनवरी, काकोरी (लखनऊ)   •   पार्टी पदाधिकारियों के मुताबिक, बदलाव संभव', font=F('b', (30 if not V else 24) * s), fill=A(GREY, q2), anchor='la')

    def sc_hook(self, im, d, t, a, b):
        self._im = im
        W, H, s, V = self.W, self.H, self.s, self.V
        cx, cy = W / 2, H * (0.46 if not V else 0.40)
        # red diagonal accents
        for i in range(3):
            x = W * (0.1 + 0.35 * i) + math.sin(t * 1.5 + i) * 30 * s
            d.polygon([(x, 0), (x + 40 * s, 0), (x - H * 0.4 + 40 * s, H), (x - H * 0.4, H)], fill=(205, 18, 38, 40))
        if t < 1.5:
            self.big_num(d, cx, cy, '6', 'यात्राएं', 0.2, t)
        elif t < 2.4:
            self.big_num(d, cx, cy, '14', 'दिन', 1.5, t, col=WHITE)
        elif t < 4.6:
            q = eo(prog(t, 2.45, 0.3))
            d.text((cx, cy - 260 * s), 'और निशाना', font=F('h', 90 * s), fill=A(GOLD, q), anchor='mm')
            p = eo(prog(t, 3.15, 0.3))
            # target rings
            for i, rr in enumerate([300, 230, 160]):
                r = rr * s * (1.3 - 0.3 * p)
                d.ellipse((cx - r, cy - r + 20 * s, cx + r, cy + r + 20 * s), outline=(205, 18, 38, int(200 * p)), width=int(6 * s))
            ang = t * 1.2
            for k in range(4):
                aa = ang + k * math.pi / 2
                r1, r2 = 120 * s, 340 * s
                d.line(((cx + r1 * math.cos(aa), cy + 20 * s + r1 * math.sin(aa)), (cx + r2 * math.cos(aa), cy + 20 * s + r2 * math.sin(aa))), fill=(255, 255, 255, int(120 * p)), width=int(4 * s))
            sc = 1.5 - 0.5 * p
            sh = (1 - prog(t, 3.35, 0.3)) * 16 * s if t > 3.3 else 0
            self.text3d(im, '2027', 300 * s, (cx + math.sin(t * 90) * sh, cy + 20 * s), WHITE, (150, 15, 30), int(30 * s), rot=-1.0 * (1 - p) + 0.12 * math.sin((t - 3.15) * 2), scale=sc, alpha=p)
        elif t < 7.7:
            p = eo(prog(t, 4.6, 0.45))
            if not V:
                box = (150 * s - (1 - p) * 300 * s, 170 * s, 650 * s - (1 - p) * 300 * s, 850 * s)
                tx, ty = 760 * s, 300 * s
            else:
                box = (W / 2 - 260 * s, 300 * s - (1 - p) * 200 * s, W / 2 + 260 * s, 930 * s - (1 - p) * 200 * s)
                tx, ty = 70 * s, 1010 * s
            self.photo_card(im, d, 'yogi', box, p, zoom=1.0 + 0.05 * prog(t, 4.6, 3.1))
            d.text(((box[0] + box[2]) / 2, box[3] - 40 * s), 'योगी आदित्यनाथ', font=F('h', 44 * s), fill=A(WHITE, p), anchor='mm')
            lines = [('उत्तर प्रदेश में भाजपा ने', 60, WHITE, 4.9), ('फूंका चुनावी', 120, GOLD, 5.6), ('बिगुल', 120, GOLD, 6.0)]
            yy = ty
            for txt, sz, col, ts in lines:
                q = eo(prog(t, ts, 0.35))
                d.text((tx + (1 - q) * 60 * s, yy), txt, font=F('h', sz * s), fill=A(col, q), anchor='la')
                yy += sz * s * 1.25
        else:
            self.versus(im, d, t, 7.7, 'विपक्ष का पलटवार?', 'yogi', 'akhilesh', 'योगी आदित्यनाथ', 'अखिलेश यादव')
            q = eo(prog(t, 9.9, 0.3))
            if q > 0:
                yb = H * (0.86 if not V else 0.70)
                pulse = 0.85 + 0.15 * math.sin(t * 10)
                lab = 'बने रहिए'
                fl = F('h', 64 * s)
                lw = tw(lab, fl) + 120 * s
                rrect(d, (cx - lw / 2, yb - 50 * s, cx + lw / 2, yb + 50 * s), 50 * s, A(RED, q * pulse))
                d.text((cx - 20 * s, yb), lab, font=fl, fill=A(WHITE, q), anchor='mm')
                ax = cx + lw / 2 - 50 * s
                d.polygon([(ax, yb - 22 * s), (ax + 26 * s, yb), (ax, yb + 22 * s)], fill=A(WHITE, q))

    def versus(self, im, d, t, t0, title, k1, k2, n1, n2):
        W, H, s, V = self.W, self.H, self.s, self.V
        p1 = eo(prog(t, t0, 0.4)); p2 = eo(prog(t, t0 + 0.25, 0.4))
        if not V:
            b1 = (200 * s - (1 - p1) * 400 * s, 230 * s, 760 * s - (1 - p1) * 400 * s, 840 * s)
            b2 = (W - 760 * s + (1 - p2) * 400 * s, 230 * s, W - 200 * s + (1 - p2) * 400 * s, 840 * s)
            ty = 150 * s
        else:
            b1 = (60 * s - (1 - p1) * 400 * s, 420 * s, 520 * s - (1 - p1) * 400 * s, 980 * s)
            b2 = (W - 520 * s + (1 - p2) * 400 * s, 420 * s, W - 60 * s + (1 - p2) * 400 * s, 980 * s)
            ty = 320 * s
        z = 1.0 + 0.05 * prog(t, t0, 3.0)
        self.photo_card(im, d, k1, b1, p1, zoom=z, border=GOLD)
        self.photo_card(im, d, k2, b2, p2, zoom=z, border=RED)
        fn = F('h', (46 if not V else 38) * s)
        d.text(((b1[0] + b1[2]) / 2, b1[3] - 40 * s), n1, font=fn, fill=A(WHITE, p1), anchor='mm')
        d.text(((b2[0] + b2[2]) / 2, b2[3] - 40 * s), n2, font=fn, fill=A(WHITE, p2), anchor='mm')
        q = eo(prog(t, t0 + 0.5, 0.3))
        cx, cy = W / 2, (b1[1] + b1[3]) / 2
        r = 90 * s * (1.4 - 0.4 * q)
        d.ellipse((cx - r, cy - r, cx + r, cy + r), fill=A(RED, q))
        d.ellipse((cx - r, cy - r, cx + r, cy + r), outline=A(WHITE, q), width=int(6 * s))
        d.text((cx, cy), 'VS', font=F('o7', 96 * s * (1.4 - 0.4 * q)), fill=A(WHITE, q), anchor='mm')
        qt = eo(prog(t, t0 + 0.2, 0.35))
        d.text((W / 2, ty), title, font=F('h', (76 if not V else 66) * s), fill=A(GOLD, qt), anchor='mm')

    def kicker(self, d, x, y, s_, a, col=GOLD, size=34):
        f = F('n7', size * self.s)
        d.rectangle((x, y + 4 * self.s, x + 8 * self.s, y + size * self.s * 1.25), fill=A(col, a))
        d.text((x + 22 * self.s, y), s_, font=f, fill=A(col, a), anchor='la')

    def sc_headline(self, im, d, t, a, b):
        x0, y0, x1, y1 = self.box
        s, V = self.s, self.V
        al = fadein_out(t, a, b)
        cy = (y0 + y1) / 2 - (40 * s if not V else 60 * s)
        self.kicker(d, x0, cy - (290 if not V else 300) * s, '2027 से पहले भाजपा का बड़ा दांव', eo(prog(t, a + 0.1, 0.5)) * al)
        fh = F('h', (130 if not V else 120) * s)
        lines = ['जन आशीर्वाद', 'यात्रा शुरू']
        for i, ln in enumerate(lines):
            p = eo(prog(t, a + 0.3 + i * 0.25, 0.6))
            yy = cy - 110 * s + i * fh.size * 1.08
            text(d, (x0 + (1 - p) * -80 * s, yy), ln, fh, A(WHITE, p * al), 'lm', shadow=int(4 * s))
        # red underline bar
        p = eo(prog(t, a + 0.9, 0.6))
        yb = cy - 110 * s + 2 * fh.size * 1.08 - 20 * s
        d.rectangle((x0, yb, x0 + p * (700 if not V else 620) * s, yb + 12 * s), fill=A(RED, al))
        # cities
        fc = F('h', (52 if not V else 44) * s)
        xs = x0
        for i, c in enumerate(['अयोध्या', 'मथुरा', 'वाराणसी']):
            p = eo(prog(t, a + 1.3 + i * 0.35, 0.4)) * al
            yy = yb + 70 * s
            d.ellipse((xs, yy - 10 * s, xs + 20 * s, yy + 10 * s), fill=A(RED, p))
            d.text((xs + 34 * s, yy), c, font=fc, fill=A(WHITE, p), anchor='lm')
            xs += tw(c, fc) + 90 * s

    def full_layer(self, im, layer, al):
        if al >= 0.999:
            im.paste(layer, (0, 0))
        elif al > 0.001:
            im.paste(layer, (0, 0), Image.new('L', layer.size, int(255 * al)))

    def sc_launch(self, im, d, t, a, b):
        x0, y0, x1, y1 = self.box
        s, V = self.s, self.V
        lay = self.street_layer(t, a, b)
        self.full_layer(im, lay, min(1.0, (t - a) / 0.25, (b - t) / 0.25))
        al = fadein_out(t, a, b)
        p = eo(prog(t, a + 0.25, 0.5)) * al
        if not V:
            px, py = x0 + 10 * s, y0 + 20 * s
        else:
            px, py = x0 + 10 * s, y0 + 10 * s
        # date chip
        fd = F('h', 46 * s)
        lab1, lab2 = '25 दिसंबर', 'अटल जयंती'
        w1 = tw(lab1, fd) + 40 * s; w2 = tw(lab2, fd) + 40 * s
        d.rectangle((px, py, px + w1 * eo(p), py + 76 * s), fill=A(RED, p))
        d.rectangle((px + w1, py, px + w1 + w2 * eo(p), py + 76 * s), fill=(255, 255, 255, int(245 * p)))
        if p > 0.4:
            d.text((px + w1 / 2, py + 38 * s), lab1, font=fd, fill=A(WHITE, p), anchor='mm')
            d.text((px + w1 + w2 / 2, py + 38 * s), lab2, font=fd, fill=A(RED, p), anchor='mm')
        # 3 places today
        p2 = eo(prog(t, a + 0.8, 0.5)) * al
        n = 1 + int(2 * eo(prog(t, a + 0.8, 0.8)))
        yy = py + 100 * s
        pw = 600 * s
        d.rounded_rectangle((px, yy, px + pw, yy + 210 * s), 16 * s, fill=(8, 16, 34, int(190 * p2)))
        d.text((px + 30 * s, yy + 105 * s), str(n), font=F('o7', 190 * s), fill=A(GOLD, p2), anchor='lm')
        d.text((px + 170 * s, yy + 62 * s), 'जगहों से', font=F('h', 60 * s), fill=A(WHITE, p2), anchor='lm')
        d.text((px + 170 * s, yy + 140 * s), 'आज शुरुआत', font=F('h', 60 * s), fill=A(WHITE, p2), anchor='lm')
        p3 = eo(prog(t, a + 2.2, 0.5)) * al
        yy2 = yy + 230 * s
        d.rounded_rectangle((px, yy2, px + pw, yy2 + 100 * s), 14 * s, fill=(8, 16, 34, int(190 * p3)))
        d.text((px + 30 * s, yy2 + 50 * s), '+3', font=F('o7', 66 * s), fill=A(RED, p3), anchor='lm')
        d.text((px + 130 * s, yy2 + 50 * s), 'यात्राएं कल, 26 दिसंबर से', font=F('b', 38 * s), fill=A(WHITE, p3), anchor='lm')

    # ================= 3D helpers (all drawn in code) =================
    @staticmethod
    def coeffs(dst, src):
        A_, B_ = [], []
        for (x, y), (u, v) in zip(dst, src):
            A_.append([x, y, 1, 0, 0, 0, -u * x, -u * y]); B_.append(u)
            A_.append([0, 0, 0, x, y, 1, -v * x, -v * y]); B_.append(v)
        return np.linalg.solve(np.array(A_, float), np.array(B_, float)).tolist()

    def paste_quad(self, im, tex, quad, alpha=1.0):
        xs = [p[0] for p in quad]; ys = [p[1] for p in quad]
        bx0, by0, bx1, by1 = int(min(xs)), int(min(ys)), int(max(xs)) + 1, int(max(ys)) + 1
        if bx1 - bx0 < 2 or by1 - by0 < 2:
            return
        w, h = tex.size
        dst = [(x - bx0, y - by0) for x, y in quad]
        c = self.coeffs(dst, [(0, 0), (w, 0), (w, h), (0, h)])
        out = tex.transform((bx1 - bx0, by1 - by0), Image.PERSPECTIVE, c, Image.BILINEAR)
        if alpha < 1:
            out.putalpha(out.getchannel('A').point(lambda v: int(v * alpha)))
        im.paste(out, (bx0, by0), out)

    def text3d_tex(self, txt, size, face, side, depth):
        key = ('t3', txt, int(size), face, side, depth)
        if not hasattr(self, '_c3'):
            self._c3 = {}
        if key in self._c3:
            return self._c3[key]
        f = F('o7', size) if txt.isdigit() else F('h', size)
        bb = f.getbbox(txt)
        w, h = bb[2] - bb[0], bb[3] - bb[1]
        pad = 10
        W_, H_ = w + depth + 2 * pad, h + depth + 2 * pad
        cv = Image.new('RGBA', (W_, H_), (0, 0, 0, 0))
        m = Image.new('L', (w + 2 * pad, h + 2 * pad), 0)
        ImageDraw.Draw(m).text((pad - bb[0], pad - bb[1]), txt, font=f, fill=255)
        for k in range(depth, 0, -1):
            sh = 0.55 + 0.45 * (1 - k / depth)
            col = tuple(int(c * sh) for c in side) + (255,)
            cv.paste(Image.new('RGBA', m.size, col), (k, k), m)
        cv.paste(Image.new('RGBA', m.size, face + (255,)), (0, 0), m)
        # glossy top highlight
        g = Image.new('L', m.size, 0)
        gd = ImageDraw.Draw(g)
        for yy in range(m.size[1] // 2):
            gd.line([(0, yy), (m.size[0], yy)], fill=int(70 * (1 - yy / (m.size[1] / 2))))
        hl = Image.new('RGBA', m.size, (255, 255, 255, 255))
        hl.putalpha(Image.fromarray(np.minimum(np.array(g), np.array(m)).astype(np.uint8)))
        cv.alpha_composite(hl, (0, 0))
        self._c3[key] = cv
        return cv

    def text3d(self, im, txt, size, center, face, side, depth, rot=0.0, scale=1.0, alpha=1.0):
        tex = self.text3d_tex(txt, size, face, side, depth)
        w, h = tex.size
        w2, h2 = w * scale / 2, h * scale / 2
        cx, cy = center
        # rotate around vertical axis with perspective
        c, s_ = math.cos(rot), math.sin(rot)
        Dp = 3.0
        pts = []
        for (x, y) in [(-w2, -h2), (w2, -h2), (w2, h2), (-w2, h2)]:
            X = x * c; Z = x * s_
            k = Dp / (Dp + Z / max(w2, 1))
            pts.append((cx + X * k, cy + y * k))
        self.paste_quad(im, tex, pts, alpha)

    def cam(self, cx, cy, f, D, yaw, pitch):
        cyw, syw, cp, sp = math.cos(yaw), math.sin(yaw), math.cos(pitch), math.sin(pitch)
        def P(X, Y, Z):
            x1 = X * cyw - Z * syw; z1 = X * syw + Z * cyw
            y2 = Y * cp + z1 * sp; z2 = -Y * sp + z1 * cp
            z3 = z2 + D
            return (cx + f * x1 / z3, cy - f * y2 / z3, z3)
        return P

    def map3d_geom(self):
        if hasattr(self, '_m3'):
            return self._m3
        ring = self.geom['coordinates'][0][::6]
        lons = [p[0] for p in ring]; lats = [p[1] for p in ring]
        lc, tc = (min(lons) + max(lons)) / 2, (min(lats) + max(lats)) / 2
        kx = math.cos(math.radians(27))
        S = 2.0 / ((max(lons) - min(lons)) * kx)
        self._m3 = (ring, lc, tc, kx, S)
        return self._m3

    def to3(self, lon, lat):
        ring, lc, tc, kx, S = self.map3d_geom()
        return ((lon - lc) * kx * S, (lat - tc) * S)

    def sc_map(self, im, d, t, a, b):
        x0, y0, x1, y1 = self.box
        s, V = self.s, self.V
        al = fadein_out(t, a, b)
        if not V:
            cx, cy, f = x0 + 480 * s, y0 + 400 * s, 1080 * s
        else:
            cx, cy, f = (x0 + x1) / 2, y0 + 360 * s, 1000 * s
        intro = eo(prog(t, a, 1.2))
        pitch = 0.2 + 0.62 * intro
        yaw = -0.30 + 0.30 * clamp((t - a) / (b - a)) + 0.04 * math.sin(t * 0.7)
        D = 3.4 - 0.25 * eio(prog(t, 37.5, 2.5))
        P = self.cam(cx, cy, f, D, yaw, pitch)
        hgt = 0.15 * intro
        # floor grid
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
        n = len(pts)
        quads = []
        for i in range(n):
            j = (i + 1) % n
            ex, ez = pts[j][0] - pts[i][0], pts[j][1] - pts[i][1]
            L = math.hypot(ex, ez) or 1
            nx, nz = ez / L, -ex / L
            light = 0.55 + 0.45 * max(0, (-nx * 0.5 - nz * 0.85))
            depth = (top[i][2] + top[j][2]) / 2
            quads.append((depth, light, (top[i][:2], top[j][:2], bot[j][:2], bot[i][:2])))
        quads.sort(key=lambda q: -q[0])
        aa = int(255 * al * min(1, intro * 2))
        for _, lg, q in quads:
            col = (int(30 * lg + 10), int(50 * lg + 14), int(110 * lg + 20), aa)
            d.polygon(q, fill=col)
        tp = [p[:2] for p in top]
        d.polygon(tp, fill=(26, 58, 118, aa))
        d.line(tp + [tp[0]], fill=(255, 40, 60, int(70 * al)), width=int(12 * s))
        d.line(tp + [tp[0]], fill=(255, 100, 110, aa), width=max(2, int(3 * s)))
        lab = P(*((lambda xz: (xz[0], hgt, xz[1]))(self.to3(78.2, 24.6))))
        d.text(lab[:2], 'उत्तर प्रदेश', font=F('h', 38 * s), fill=(255, 255, 255, int(70 * al)), anchor='mm')
        # routes to Lucknow (3D arcs)
        LX, LZ = self.to3(*LKO)
        lp = eo(prog(t, 38.2, 1.8))
        for k, (lon, lat, nm, g, ts) in CITIES.items():
            if lp <= 0 or t < ts:
                continue
            X0, Z0 = self.to3(lon, lat)
            seg = []
            N_ = 28
            for i in range(int(N_ * lp) + 1):
                u = i / N_
                seg.append(P(X0 + (LX - X0) * u, hgt + 0.35 * math.sin(math.pi * u), Z0 + (LZ - Z0) * u)[:2])
            col = RED if g == 1 else GOLD
            if len(seg) > 1:
                d.line(seg, fill=col + (int(90 * al),), width=int(14 * s))
                d.line(seg, fill=col + (int(255 * al),), width=int(5 * s))
        self.map_raths(d, P, D, yaw, pitch, hgt, t, al, CITIES, LKO, self.to3)
        # Lucknow tower
        lq = eo(prog(t, 39.9, 0.6)) * al
        if lq > 0:
            b0 = P(LX, hgt, LZ); tt = P(LX, hgt + 0.42 * lq, LZ)
            d.line((b0[:2], tt[:2]), fill=A(WHITE, lq), width=int(6 * s))
            r = 24 * s * (1 + 0.12 * math.sin(t * 5))
            d.ellipse((tt[0] - r * 1.8, tt[1] - r * 1.8, tt[0] + r * 1.8, tt[1] + r * 1.8), fill=(255, 255, 255, int(40 * lq)))
            self.star(d, tt[:2], r, A(WHITE, lq))
            fl = F('h', 38 * s)
            lab = 'लखनऊ  •  7 जनवरी'
            lw = tw(lab, fl) + 30 * s
            bx = (tt[0] - lw / 2, tt[1] - 96 * s, tt[0] + lw / 2, tt[1] - 40 * s)
            rrect(d, bx, 8 * s, (255, 255, 255, int(240 * lq)))
            d.text(((bx[0] + bx[2]) / 2, (bx[1] + bx[3]) / 2), lab, font=fl, fill=A(INK, lq), anchor='mm')
        # city pillars
        order = sorted(CITIES.items(), key=lambda kv: -P(*((lambda xz: (xz[0], 0, xz[1]))(self.to3(kv[1][0], kv[1][1]))))[2])
        for k, (lon, lat, nm, g, ts) in order:
            if t < ts:
                continue
            X, Z = self.to3(lon, lat)
            q = eo(prog(t, ts, 0.5)) * al
            col = RED if g == 1 else GOLD
            b0 = P(X, hgt, Z); tp_ = P(X, hgt + 0.22 * q, Z)
            pulse = (t - ts) % 1.4 / 1.4
            rx, ry = (16 + 46 * pulse) * s, (16 + 46 * pulse) * s * 0.45
            d.ellipse((b0[0] - rx, b0[1] - ry, b0[0] + rx, b0[1] + ry), outline=col + (int(200 * (1 - pulse) * q),), width=int(3 * s))
            d.line((b0[:2], tp_[:2]), fill=col + (int(255 * q),), width=int(6 * s))
            r = 14 * s
            d.ellipse((tp_[0] - r, tp_[1] - r, tp_[0] + r, tp_[1] + r), fill=A(WHITE, q))
            d.ellipse((tp_[0] - r * 0.6, tp_[1] - r * 0.6, tp_[0] + r * 0.6, tp_[1] + r * 0.6), fill=A(col, q))
            fl = F('h', 36 * s)
            lw = tw(nm, fl) + 24 * s
            lx, ly = tp_[0] - lw / 2, tp_[1] - 70 * s
            if k == 'gorakhpur':
                lx = tp_[0] + 8 * s
            if k == 'ayodhya':
                lx = tp_[0] - lw - 8 * s
            rrect(d, (lx, ly, lx + lw, ly + 50 * s), 6 * s, col + (int(240 * q),))
            d.text((lx + lw / 2, ly + 25 * s), nm, font=fl, fill=A(WHITE if g == 1 else INK, q), anchor='mm')
        self.map_panel(d, t, a, b, al)

    def star(self, d, c, r, fill):
        pts = []
        for i in range(10):
            ang = -math.pi / 2 + i * math.pi / 5
            rr = r if i % 2 == 0 else r * 0.45
            pts.append((c[0] + rr * math.cos(ang), c[1] + rr * math.sin(ang)))
        d.polygon(pts, fill=fill)

    def map_panel(self, d, t, a, b, al):
        x0, y0, x1, y1 = self.box
        s, V = self.s, self.V
        if not V:
            px, py, pw = x0 + 1080 * s, y0 + 10 * s, x1 - (x0 + 1080 * s)
            rowh, fs = 64 * s, 34
        else:
            px, py, pw = x0, y0 + 720 * s, x1 - x0
            rowh, fs = 46 * s, 30
        groups = [
            ('25 दिसंबर  •  आज', RED, [('अयोध्या', 'योगी आदित्यनाथ', 18.07), ('मथुरा', 'रेखा गुप्ता', 22.46), ('वाराणसी', 'देवेंद्र फडणवीस', 25.16)]),
            ('26 दिसंबर  •  कल', GOLD, [('सहारनपुर', '', 30.32), ('झांसी', '', 31.08), ('गोरखपुर', '', 31.75)]),
        ]
        yy = py
        fhd = F('n7', fs * s)
        frw = F('b', (fs + 2) * s)
        if V:
            # two columns in vertical
            colw = pw / 2 - 10 * s
            for gi, (hd, col, rows) in enumerate(groups):
                cx = px + gi * (colw + 20 * s)
                q = eo(prog(t, rows[0][2] - 0.2, 0.4)) * al
                d.rectangle((cx, yy, cx + colw, yy + 50 * s), fill=A(col, q))
                d.text((cx + 16 * s, yy + 25 * s), hd, font=fhd, fill=A(WHITE if col == RED else INK, q), anchor='lm')
                for ri, (c, ldr, ts) in enumerate(rows):
                    r = eo(prog(t, ts, 0.4)) * al
                    ry = yy + 60 * s + ri * rowh
                    d.rectangle((cx, ry, cx + colw, ry + rowh - 6 * s), fill=(255, 255, 255, int(26 * r)))
                    txt = c
                    d.text((cx + 16 * s, ry + rowh / 2 - 3 * s), txt, font=frw, fill=A(WHITE, r), anchor='lm')
            yy2 = yy + 60 * s + 3 * rowh + 14 * s
        else:
            for gi, (hd, col, rows) in enumerate(groups):
                q = eo(prog(t, rows[0][2] - 0.2, 0.4)) * al
                d.rectangle((px, yy, px + pw, yy + 54 * s), fill=A(col, q))
                d.text((px + 20 * s, yy + 27 * s), hd, font=fhd, fill=A(WHITE if col == RED else INK, q), anchor='lm')
                yy += 62 * s
                for c, ldr, ts in rows:
                    r = eo(prog(t, ts, 0.4)) * al
                    d.rectangle((px + (1 - r) * 40 * s, yy, px + pw, yy + rowh - 8 * s), fill=(255, 255, 255, int(26 * r)))
                    d.text((px + 20 * s, yy + rowh / 2 - 4 * s), c, font=frw, fill=A(WHITE, r), anchor='lm')
                    if ldr:
                        d.text((px + pw - 20 * s, yy + rowh / 2 - 4 * s), ldr, font=F('b', 30 * s), fill=A(GREY, r), anchor='rm')
                    yy += rowh
                yy += 14 * s
            yy2 = yy
        q = eo(prog(t, 41.5, 0.5)) * al
        if q > 0:
            hh = (120 if not V else 100) * s
            rrect(d, (px, yy2, px + pw, yy2 + hh), 10 * s, (255, 255, 255, int(245 * q)))
            d.rectangle((px, yy2, px + 12 * s, yy2 + hh), fill=A(RED, q))
            d.text((px + 34 * s, yy2 + hh * 0.32), '7 जनवरी: लखनऊ में समापन', font=F('h', (40 if not V else 36) * s), fill=A(INK, q), anchor='lm')
            d.text((px + 34 * s, yy2 + hh * 0.72), 'प्रधानमंत्री मोदी करेंगे मार्गदर्शन', font=F('b', (32 if not V else 30) * s), fill=A(DRED, q), anchor='lm')

    def sc_objective(self, im, d, t, a, b):
        x0, y0, x1, y1 = self.box
        s, V = self.s, self.V
        al = fadein_out(t, a, b)
        self.kicker(d, x0, y0 + 30 * s, 'पार्टी के मुताबिक यात्रा का मकसद', eo(prog(t, a, 0.4)) * al)
        if not V:
            cards = [((x0, y0 + 170 * s, x0 + 700 * s, y0 + 520 * s), 'केंद्र और राज्य', 'सरकार की योजनाएं', a + 0.3),
                     ((x1 - 700 * s, y0 + 170 * s, x1, y0 + 520 * s), 'लाभार्थियों', 'तक पहुंचाना', a + 1.4)]
            ar = ((x0 + 740 * s, y0 + 345 * s), (x1 - 740 * s, y0 + 345 * s))
        else:
            cards = [((x0, y0 + 140 * s, x1, y0 + 440 * s), 'केंद्र और राज्य', 'सरकार की योजनाएं', a + 0.3),
                     ((x0, y0 + 600 * s, x1, y0 + 900 * s), 'लाभार्थियों', 'तक पहुंचाना', a + 1.4)]
            ar = (((x0 + x1) / 2, y0 + 460 * s), ((x0 + x1) / 2, y0 + 580 * s))
        for i, (bx, l1, l2, ts) in enumerate(cards):
            p = eo(prog(t, ts, 0.5)) * al
            col = RED if i == 0 else GOLD
            rrect(d, bx, 18 * s, (255, 255, 255, int(24 * p)))
            d.rectangle((bx[0], bx[1], bx[2], bx[1] + 12 * s), fill=A(col, p))
            cx = (bx[0] + bx[2]) / 2
            d.text((cx, bx[1] + (bx[3] - bx[1]) * 0.42), l1, font=F('h', 76 * s), fill=A(WHITE, p), anchor='mm')
            d.text((cx, bx[1] + (bx[3] - bx[1]) * 0.72), l2, font=F('b', 52 * s), fill=A(col, p), anchor='mm')
        p = eo(prog(t, a + 0.9, 0.6)) * al
        (ax, ay), (bx_, by) = ar
        ex, ey = ax + (bx_ - ax) * p, ay + (by - ay) * p
        d.line(((ax, ay), (ex, ey)), fill=A(WHITE, al), width=int(8 * s))
        if p > 0.9:
            if not V:
                d.polygon([(ex + 10 * s, ey), (ex - 26 * s, ey - 24 * s), (ex - 26 * s, ey + 24 * s)], fill=A(WHITE, al))
            else:
                d.polygon([(ex, ey + 10 * s), (ex - 24 * s, ey - 26 * s), (ex + 24 * s, ey - 26 * s)], fill=A(WHITE, al))
        q = eo(prog(t, a + 2.2, 0.5)) * al
        d.text((x0 if not V else (x0 + x1) / 2, (y0 + 600 * s) if not V else (y0 + 960 * s)), 'प्रदेश भाजपा अध्यक्ष पंकज चौधरी के अनुसार', font=F('b', 34 * s), fill=A(GREY, q), anchor='la' if not V else 'ma')

    def quote_card(self, im, d, t, a, b, qtxt, who, sub, kick, quoted=True, accent=RED, photo=None):
        x0, y0, x1, y1 = self.box
        s, V = self.s, self.V
        al = fadein_out(t, a, b)
        tx1 = x1
        ytop = y0
        if photo:
            p = eo(prog(t, a + 0.1, 0.45)) * al
            if not V:
                pb = (x1 - 470 * s + (1 - p) * 120 * s, y0 + 30 * s, x1 - 20 * s + (1 - p) * 120 * s, y0 + 600 * s)
                tx1 = x1 - 520 * s
            else:
                pb = (x0 + 200 * s, y0 - 10 * s, x1 - 200 * s, y0 + 470 * s)
                ytop = y0 + 470 * s
            self.photo_card(im, d, photo, pb, p, zoom=1.0 + 0.06 * prog(t, a, b - a), border=accent)
        self.kicker(d, x0, ytop + 10 * s, kick, eo(prog(t, a, 0.4)) * al, col=accent)
        p = eo(prog(t, a + 0.15, 0.5)) * al
        if quoted:
            d.text((x0 - 6 * s, ytop + 50 * s), '“', font=F('i8', (260 if not V else 200) * s), fill=A(accent, p), anchor='la')
        fq = F('h', (72 if not V else 62) * s)
        maxw = (tx1 - x0 - 40 * s)
        lines = [l for seg in qtxt.split('|') for l in wrap(seg, fq, maxw)]
        yq = ytop + (200 if not V else 170) * s
        for i, ln in enumerate(lines):
            r = eo(prog(t, a + 0.4 + i * 0.35, 0.5)) * al
            d.text((x0 + (1 - r) * 40 * s + (20 * s if not V else 0), yq + i * fq.size * 1.32), ln, font=fq, fill=A(WHITE, r), anchor='la')
        ya = yq + len(lines) * fq.size * 1.32 + 30 * s
        r = eo(prog(t, a + 0.8 + len(lines) * 0.3, 0.5)) * al
        d.rectangle((x0 + 20 * s, ya, x0 + 20 * s + 120 * s * r, ya + 8 * s), fill=A(GOLD, r))
        d.text((x0 + 20 * s, ya + 26 * s), who, font=F('h', 54 * s), fill=A(GOLD, r), anchor='la')
        d.text((x0 + 20 * s, ya + 100 * s), sub, font=F('b', (34 if not V else 30) * s), fill=A(GREY, r), anchor='la')

    def sc_teaser(self, im, d, t, a, b):
        x0, y0, x1, y1 = self.box
        s, V = self.s, self.V
        al = fadein_out(t, a, b)
        p = eo(prog(t, a, 0.45)) * al
        if not V:
            pb = (x0 + 20 * s, y0 + 20 * s, x0 + 560 * s, y0 + 640 * s)
            tx, ty = x0 + 660 * s, y0 + 120 * s
        else:
            pb = (x0 + 220 * s, y0, x1 - 220 * s, y0 + 450 * s)
            tx, ty = x0, y0 + 490 * s
        self.photo_card(im, d, 'yogi', pb, p, zoom=1.0 + 0.08 * prog(t, a, b - a))
        self.kicker(d, tx, ty, 'अब सुनिए', eo(prog(t, a + 0.2, 0.4)) * al, size=44)
        for i, (ln, sz, col) in enumerate([('अयोध्या के मंच से', 74, WHITE), ('क्या बोले', 74, WHITE), ('मुख्यमंत्री?', 96, GOLD)]):
            q = eo(prog(t, a + 0.5 + i * 0.3, 0.4)) * al
            d.text((tx + (1 - q) * 50 * s, ty + 90 * s + i * 112 * s), ln, font=F('h', sz * s), fill=A(col, q), anchor='la')
        q = eo(prog(t, a + 1.6, 0.4)) * al
        d.text((tx, ty + 450 * s), 'राम कथा पार्क, अयोध्या  •  25 दिसंबर', font=F('b', 34 * s), fill=A(GREY, q), anchor='la')

    def sc_versus(self, im, d, t, a, b):
        al = fadein_out(t, a, b, fi=0.2, fo=0.2)
        self.versus(im, d, t, a, 'लेकिन विपक्ष चुप नहीं', 'yogi', 'akhilesh', 'भाजपा', 'समाजवादी पार्टी')

    def sc_quote1(self, im, d, t, a, b):
        self.quote_card(im, d, t, a, b, 'आज अयोध्या में कहने आया हूं कि|2027 का वर्ष महत्वपूर्ण है।',
                        'योगी आदित्यनाथ', 'मुख्यमंत्री, उत्तर प्रदेश  •  राम कथा पार्क', 'क्या बोले मुख्यमंत्री', photo='yogi')

    def sc_quote2(self, im, d, t, a, b):
        self.quote_card(im, d, t, a, b, 'उत्तर प्रदेश की जनता का आशीर्वाद|मोदी जी और कमल निशान के साथ है।',
                        'योगी आदित्यनाथ', 'मुख्यमंत्री, उत्तर प्रदेश  •  अयोध्या', 'क्या बोले मुख्यमंत्री', photo='yogi')

    def sc_akhilesh(self, im, d, t, a, b):
        self.quote_card(im, d, t, a, b, 'दावा: 2027 में भाजपा की|बड़ी हार होगी',
                        'अखिलेश यादव', 'अध्यक्ष, समाजवादी पार्टी  •  गुजरात में', 'विपक्ष का पलटवार', quoted=False, accent=GOLD, photo='akhilesh')

    def sc_tiwari(self, im, d, t, a, b):
        self.quote_card(im, d, t, a, b, 'सपा और कांग्रेस का गठबंधन होगा,|सीटों पर बातचीत जारी है',
                        'प्रमोद तिवारी', 'सांसद, कांग्रेस  •  लखनऊ', 'गठबंधन पर बयान', quoted=False, accent=GOLD)

    def sc_poll(self, im, d, t, a, b):
        W, H, s, V = self.W, self.H, self.s, self.V
        x0, y0, x1, y1 = self.box
        al = fadein_out(t, a, b)
        cx = (x0 + x1) / 2
        self.kicker(d, x0, y0 + 10 * s, 'आपकी राय', eo(prog(t, a, 0.4)) * al, size=44)
        fq = F('h', (80 if not V else 64) * s)
        lines = ['क्या इस यात्रा से', 'भाजपा को फायदा होगा?']
        for i, ln in enumerate(lines):
            q = eo(prog(t, a + 0.2 + i * 0.25, 0.4)) * al
            d.text((cx, y0 + (130 if not V else 190) * s + i * fq.size * 1.25), ln, font=fq, fill=A(WHITE, q), anchor='mm')
        yb = y0 + (320 if not V else 420) * s
        bw, bh = (300 if not V else 260) * s, 110 * s
        for i, (lab, col) in enumerate([('हां', GOLD), ('नहीं', RED)]):
            q = eo(prog(t, a + 0.9 + i * 0.2, 0.35)) * al
            bx = cx - bw - 30 * s if i == 0 else cx + 30 * s
            pulse = 1 + 0.04 * math.sin(t * 6 + i * 2)
            rrect(d, (bx, yb, bx + bw * pulse, yb + bh), 55 * s, A(col, q))
            d.text((bx + bw * pulse / 2, yb + bh / 2), lab, font=F('h', 64 * s), fill=A(WHITE if col == RED else INK, q), anchor='mm')
        # comment prompt
        q = eo(prog(t, 95.9, 0.4)) * al
        yc = yb + bh + (50 if not V else 80) * s
        if q > 0:
            lab = 'अपनी राय कमेंट में लिखिए'
            fl = F('h', (50 if not V else 42) * s)
            lw = tw(lab, fl) + 110 * s
            bx = cx - lw / 2
            rrect(d, (bx, yc, bx + lw, yc + 90 * s), 20 * s, (255, 255, 255, int(235 * q)))
            # speech bubble icon
            ix, iy = bx + 30 * s, yc + 22 * s
            d.rounded_rectangle((ix, iy, ix + 50 * s, iy + 36 * s), 8 * s, fill=A(RED, q))
            d.polygon([(ix + 10 * s, iy + 36 * s), (ix + 22 * s, iy + 36 * s), (ix + 8 * s, iy + 50 * s)], fill=A(RED, q))
            d.text((bx + 95 * s, yc + 45 * s), lab, font=fl, fill=A(INK, q), anchor='lm')
        # subscribe button
        q = eo(prog(t, 98.1, 0.4)) * al
        if q > 0:
            ys = yc + (125 if not V else 120) * s
            clicked = t > 99.3
            lab = 'सब्सक्राइब्ड' if clicked else 'सब्सक्राइब करें'
            col = (90, 96, 110) if clicked else RED
            fl = F('h', 54 * s)
            lw = tw('सब्सक्राइब करें', fl) + 120 * s
            bx = cx - lw / 2 - 50 * s
            press = 1 - 0.06 * math.exp(-((t - 99.25) / 0.08) ** 2)
            rrect(d, (bx, ys, bx + lw * press, ys + 100 * s), 16 * s, A(col, q))
            d.text((bx + lw * press / 2, ys + 50 * s), lab, font=fl, fill=A(WHITE, q), anchor='mm')
            # bell
            bxl = bx + lw + 50 * s
            sw = math.sin((t - 99.6) * 18) * 18 * math.exp(-max(0, t - 99.6) * 2) if t > 99.6 else 0
            self.bell(d, bxl + 40 * s, ys + 50 * s, 38 * s, sw, A(WHITE, q))
            # cursor
            if 98.6 < t < 100.2:
                cp = eo(prog(t, 98.6, 0.6))
                mx = bx + lw * 0.7 + (1 - cp) * 200 * s
                my = ys + 70 * s + (1 - cp) * 150 * s
                d.polygon([(mx, my), (mx, my + 50 * s), (mx + 14 * s, my + 38 * s), (mx + 34 * s, my + 36 * s)], fill=A(WHITE, q), outline=A(INK, q))

    def bell(self, d, cx, cy, r, ang, fill):
        a = math.radians(ang)
        def R(x, y):
            return (cx + x * math.cos(a) - y * math.sin(a), cy + x * math.sin(a) + y * math.cos(a))
        pts = [R(-r * 0.75, r * 0.5), R(-r * 0.6, -r * 0.2), R(-r * 0.35, -r * 0.7), R(0, -r * 0.85), R(r * 0.35, -r * 0.7), R(r * 0.6, -r * 0.2), R(r * 0.75, r * 0.5)]
        d.polygon(pts, fill=fill)
        c = R(0, r * 0.7)
        d.ellipse((c[0] - r * 0.18, c[1] - r * 0.18, c[0] + r * 0.18, c[1] + r * 0.18), fill=fill)

    def sc_next(self, im, d, t, a, b):
        x0, y0, x1, y1 = self.box
        s, V = self.s, self.V
        lay = self.stage_layer(t, a, b)
        self.full_layer(im, lay, min(1.0, (t - a) / 0.25, (b - t) / 0.25))
        al = fadein_out(t, a, b)
        self.kicker(d, x0, y0 + 10 * s, 'आगे क्या', eo(prog(t, a, 0.4)) * al, size=44)
        nodes = [('25 दिसंबर', '3 यात्राएं शुरू'), ('26 दिसंबर', '3 और यात्राएं'), ('7 जनवरी', 'लखनऊ में समापन')]
        p = eio(prog(t, a + 0.3, 3.0))
        fd, fl = F('h', 40 * s), F('b', 34 * s)
        if not V:
            cw = 520 * s; gap = 30 * s
            xs = [x0 + i * (cw + gap) for i in range(3)]
            ys = [y0 + 90 * s] * 3
        else:
            cw = 560 * s
            xs = [x0 + 10 * s] * 3
            ys = [y0 + 90 * s + i * 130 * s for i in range(3)]
        for i, (dt, l1) in enumerate(nodes):
            q = eo((p - i * 0.33 + 0.05) / 0.15) * al
            if q <= 0.01:
                continue
            x, y = xs[i], ys[i]
            d.rounded_rectangle((x, y, x + cw, y + 110 * s), 14 * s, fill=(8, 16, 34, int(200 * q)))
            d.rectangle((x, y, x + 12 * s, y + 110 * s), fill=A(GOLD if i == 2 else RED, q))
            d.text((x + 36 * s, y + 34 * s), dt, font=fd, fill=A(GOLD if i == 2 else WHITE, q), anchor='lm')
            d.text((x + 36 * s, y + 80 * s), l1, font=fl, fill=A(WHITE, q), anchor='lm')

    def sc_end(self, im, d, t, a, b):
        W, H, s, V = self.W, self.H, self.s, self.V
        al = eo(prog(t, a + 0.2, 0.6)) * (1 - prog(t, b - 0.6, 0.6))
        cx, cy = W / 2, H * (0.42 if not V else 0.38)
        h = 96 * s
        f = F('i8', h * 0.62)
        wl = tw('NEWS', f) + h * 0.5 + tw('EDITION', f) + h * 0.5
        self.wordmark(d, cx - wl / 2, cy - h, h, al)
        q = eo(prog(t, a + 0.7, 0.5)) * (1 - prog(t, b - 0.6, 0.6))
        d.text((cx, cy + 70 * s), 'newsedition.in', font=F('i8', 54 * s), fill=A(WHITE, q), anchor='mm')
        d.text((cx, cy + 150 * s), 'ख़बर, तथ्यों के साथ', font=F('h', 44 * s), fill=A(GOLD, q), anchor='mm')
        handles = ['YouTube  @newsedition1', 'X  @newsedition_1', 'Instagram  newseditionofficial']
        fhh = F('i5', 30 * s)
        if not V:
            line = '      •      '.join(handles)
            d.text((cx, cy + 260 * s), line, font=fhh, fill=A(GREY, q), anchor='mm')
        else:
            for i, hnd in enumerate(handles):
                d.text((cx, cy + 260 * s + i * 56 * s), hnd, font=fhh, fill=A(GREY, q), anchor='mm')

    def frame(self, t):
        im = self.bg.copy()
        d = ImageDraw.Draw(im, 'RGBA')
        self.beams(d, t)
        self.scene(im, d, t)
        # slow punch-in per scene
        for name, a, b in SCENES:
            if a <= t < b and name not in ('sting', 'end'):
                z = 1.0 + 0.03 * clamp((t - a) / max(0.1, b - a))
                if z > 1.001:
                    W, H = self.W, self.H
                    cw, ch = W / z, H / z
                    im = im.crop((int((W - cw) / 2), int((H - ch) / 2), int((W + cw) / 2), int((H + ch) / 2))).resize((W, H), Image.BILINEAR)
                    d = ImageDraw.Draw(im, 'RGBA')
        self.chrome(im, d, t)
        self.wipe(d, t)
        for name, a, b in SCENES[1:]:
            if a <= t < a + 0.12:
                d.rectangle((0, 0, self.W, self.H), fill=(255, 255, 255, int(110 * (1 - (t - a) / 0.12))))
        return im


def main():
    W, H, f0, f1, out = int(sys.argv[1]), int(sys.argv[2]), int(sys.argv[3]), int(sys.argv[4]), sys.argv[5]
    r = R(W, H)
    if out.endswith('.png'):
        r.frame(f0 / FPS).save(out); return
    p = subprocess.Popen(['ffmpeg', '-y', '-loglevel', 'error', '-f', 'rawvideo', '-pix_fmt', 'rgb24',
                          '-s', f'{W}x{H}', '-r', str(FPS), '-i', '-', '-c:v', 'libx264', '-preset', 'medium',
                          '-crf', '18', '-pix_fmt', 'yuv420p', out], stdin=subprocess.PIPE)
    for fi in range(f0, f1):
        p.stdin.write(r.frame(fi / FPS).tobytes())
    p.stdin.close(); p.wait()

if __name__ == '__main__':
    main()
