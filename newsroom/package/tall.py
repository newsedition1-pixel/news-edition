"""The 9:16 look of the 3D news package (1 Jan 2027: the owner wants every video to look professional; the quality desk stopped
the older vertical scenes for half-empty screens and one map behind everything).

Every scene fills the screen above the captions and looks different from the one before it:
- a licensed photo of the place the story is about (spec photos b1..b4, found by run.mjs) moves slowly behind the graphics, graded
  dark blue, so words stay readable; with none, the background is drawn;
- cards are 3D slabs with thickness that swing in and keep turning a little;
- people are shown large. The 16:9 video keeps the scenes of pkg_render.py.
"""
import math
import os
import numpy as np
from PIL import Image, ImageDraw, ImageFilter
from render4 import F, A, eo, eio, prog, clamp, fadein_out, rrect, tw, wrap, RED, GOLD, WHITE, INK, GREY, NAVY

TOP, BOT = 232, 1352          # the free screen between the header and the captions
X0, X1 = 54, 1026
DEEP = (9, 20, 46)
BLUE = (18, 44, 98)


def _fit(txt, face, size, maxw, n, least):
    while True:
        f = F(face, size)
        ls = [l for seg in str(txt).split('|') for l in wrap(seg.strip(), f, maxw)]
        if (len(ls) <= n and all(tw(l, f) <= maxw for l in ls)) or size <= least:
            return f, ls[:n], len(ls) <= n
        size -= 4


def lines_of(txt, face, size, maxw, most, least=40):
    """The text in at most `most` lines, as large as that allows; fewer lines when they come out nearly as large; even lines."""
    f, ls, _ = _fit(txt, face, size, maxw, most, least)
    for n in range(1, len(ls)):
        g, l2, ok = _fit(txt, face, size, maxw, n, least)
        if ok and g.size >= 0.74 * f.size:
            f, ls = g, l2
            break
    if len(ls) > 1 and '|' not in str(txt):
        for w in range(int(maxw * 0.5), int(maxw), 20):          # no last line with one short word
            even = wrap(str(txt).strip(), f, w)
            if len(even) == len(ls) and all(tw(l, f) <= maxw for l in even):
                return f, even
    return f, ls


class Tall:
    """Mixed in front of Pkg for the vertical video (pkg_render.py main)."""

    # ---------- backgrounds ----------
    _label = ''

    def frame(self, t):
        self._label = ''
        return super().frame(t)

    def _cover(self, key, w, h, zoom=1.0):
        """The photo scaled to cover w x h (times zoom), kept for the next frame."""
        c = self.__dict__.setdefault('_covers', {})
        k = (key, w, h, zoom)
        if k not in c:
            src = self.photos[key]
            sc = max(w / src.width, h / src.height) * zoom
            c[k] = src.resize((max(w, int(src.width * sc) + 1), max(h, int(src.height * sc) + 1)), Image.LANCZOS)
        return c[k]

    def _shade(self, dark):
        c = self.__dict__.setdefault('_shades', {})
        if dark not in c:
            y = np.linspace(0, 1, self.H)[:, None]
            k = np.clip(dark + 0.34 * np.clip((y - 0.42) / 0.30, 0, 1) + 0.22 * np.clip((0.14 - y) / 0.14, 0, 1), 0, 0.95)
            m = Image.fromarray(np.repeat((k * 255).astype(np.uint8), self.W, 1), 'L')
            c[dark] = (Image.new('RGB', (self.W, self.H), DEEP), m)
        return c[dark]

    def backdrop(self, im, t, a, b, sc, dark=0.55, label=True):
        """The scene's place photo over the whole screen with a slow camera move; a drawn background when it has none."""
        key = sc.get('bg')
        u = clamp((t - a) / max(0.1, b - a))
        n = self.current(t)[0]
        way = 1 if (n if isinstance(n, int) else 0) % 2 == 0 else -1
        info = (self.spec.get('photos') or {}).get(key) or {}
        if self.has(key) and info.get('frames'):                 # a stock clip: its frames, forwards and back again
            n_ = max(1, int(info.get('count', 1)))
            k = int((t - a) * 25) % max(1, 2 * n_ - 2)
            k = k if k < n_ else 2 * n_ - 2 - k
            im.paste(Image.open(os.path.join(info['frames'], f'{k + 1:04d}.jpg')).convert('RGB').resize((self.W, self.H), Image.BILINEAR), (0, 0))
            tint, m = self._shade(min(0.5, dark))
            im.paste(tint, (0, 0), m)
            self.label('प्रतीकात्मक दृश्य')
            return True
        if self.has(key):
            W, H = self.W, self.H
            big = self._cover(key, W, H, 1.16)
            z = 1.0 - 0.10 * (u if way > 0 else 1 - u)          # the camera moves in, then out in the next scene
            w, h = W * 1.14 * z, H * 1.14 * z
            mx, my = big.width - w, big.height - h
            ox = mx * (0.5 + way * (u - 0.5) * 0.5)
            oy = my * 0.5
            im.paste(big.resize((W, H), Image.BILINEAR, (ox, oy, ox + w, oy + h)), (0, 0))
            tint, m = self._shade(dark)
            im.paste(tint, (0, 0), m)
            if label and info.get('name'):
                self.label(f"फ़ाइल फ़ोटो: {info['name']}")
            return True
        d = ImageDraw.Draw(im, 'RGBA')
        for i in range(5):                                       # broad light bands, slowly turning
            x = -300 + i * 420 + 90 * math.sin(t * 0.35 + i) + way * 60 * u
            d.polygon([(x, 0), (x + 190, 0), (x - 420, self.H), (x - 610, self.H)], fill=(60, 110, 210, 20 if i % 2 else 34))
        return False

    def label(self, txt):
        """What the picture behind is, small above the ticker: nobody should take it for a picture of this event."""
        self._label = txt

    def chrome(self, im, d, t):
        super().chrome(im, d, t)
        if self._label:
            d.text((X1 + 4, 1537), self._label, font=F('b', 27), fill=(226, 232, 244, 235), anchor='rm', stroke_width=2, stroke_fill=(0, 0, 0, 200))

    def placard(self, im, key, t, a, q, cx, cy, w, h, edge=(150, 92, 0), border=GOLD):
        """A person's photo as a turning 3D card, marked as a file photo (a small or an old one, which would look poor full screen)."""
        tex = self.photo_tex(key, w, h, border, 12, focus=0.3)
        self.slab(im, tex, cx - (1 - q) * 600, cy, yaw=0.18 + 0.05 * math.sin((t - a) * 0.9), depth=44, alpha=q, edge=edge)
        d = ImageDraw.Draw(im, 'RGBA')
        f = F('b', 30)
        txt = 'फ़ाइल फ़ोटो'
        x, y = cx - w / 2 + 26, cy - h / 2 + 30
        d.rectangle((x, y, x + tw(txt, f) + 32, y + 46), fill=(0, 0, 0, int(170 * q)))
        d.text((x + 16, y + 23), txt, font=f, fill=A(WHITE, q), anchor='lm')

    def card_only(self, key):
        return bool((self.spec.get('photos', {}).get(key) or {}).get('card'))

    # ---------- the 3D slab ----------
    def slab(self, im, tex, cx, cy, yaw=0.0, pitch=0.0, depth=34, scale=1.0, alpha=1.0, edge=(120, 14, 28)):
        """A card with thickness, turned by yaw and pitch, drawn in perspective with its two visible edges and a soft shadow."""
        if alpha <= 0.01 or scale <= 0.02:
            return
        w, h = tex.width * scale / 2, tex.height * scale / 2
        D = 2600.0
        cyw, syw, cp, sp = math.cos(yaw), math.sin(yaw), math.cos(pitch), math.sin(pitch)

        def P(x, y, z):
            X, Z = x * cyw + z * syw, -x * syw + z * cyw
            Y, Z = y * cp - Z * sp, y * sp + Z * cp
            k = D / (D + Z)
            return (cx + X * k, cy + Y * k)

        dz = depth * scale
        f = [P(-w, -h, 0), P(w, -h, 0), P(w, h, 0), P(-w, h, 0)]
        r = [P(-w, -h, dz), P(w, -h, dz), P(w, h, dz), P(-w, h, dz)]
        d = ImageDraw.Draw(im, 'RGBA')
        off = 26 * scale
        d.polygon([(x + off * 0.5, y + off) for x, y in r], fill=(0, 0, 0, int(105 * alpha)))
        dark = tuple(int(c * 0.6) for c in edge)
        for i, j, col in ((0, 1, edge), (1, 2, dark), (2, 3, dark), (3, 0, edge)):
            q = (f[i], f[j], r[j], r[i])
            # an edge faces the viewer when its corners run the other way round on the screen
            if sum(q[k][0] * q[(k + 1) % 4][1] - q[(k + 1) % 4][0] * q[k][1] for k in range(4)) < 0:
                d.polygon(q, fill=A(col, alpha))
        # A clear rim of 3 px around the card: its edges are then blended, not stepped.
        face = Image.new('RGBA', (tex.width + 6, tex.height + 6), tex.getpixel((tex.width // 2, 2))[:3] + (0,))
        face.paste(tex.convert('RGBA'), (3, 3))
        m = 3 * scale
        self.paste_quad(im, face, [P(-w - m, -h - m, 0), P(w + m, -h - m, 0), P(w + m, h + m, 0), P(-w - m, h + m, 0)], alpha)

    def _tex(self, key, make):
        c = self.__dict__.setdefault('_texs', {})
        if key not in c:
            c[key] = make()
        return c[key]

    @staticmethod
    def panel(w, h, top=(24, 54, 116), bottom=(10, 24, 58), bar=None, light=False):
        """A card face: a gradient with a bright upper edge and, if asked, a colour bar on the left."""
        if light:
            top, bottom = (255, 255, 255), (226, 232, 244)
        g = np.linspace(0, 1, h)[:, None, None]
        arr = (np.array(top, float) * (1 - g) + np.array(bottom, float) * g).astype(np.uint8)
        im = Image.fromarray(np.repeat(arr, w, 1), 'RGB').convert('RGBA')
        d = ImageDraw.Draw(im, 'RGBA')
        d.rectangle((0, 0, w, 5), fill=(255, 255, 255, 90))
        if bar:
            d.rectangle((0, 0, 16, h), fill=bar + (255,))
        return im

    def photo_tex(self, key, w, h, border=GOLD, bw=10, grey=False, focus=0.3, zoom=1.0):
        focus = (self.spec.get('photos', {}).get(key) or {}).get('focus', focus) if key[0] == 'b' else focus

        def make():
            ph = self.photo_fit(key, w - 2 * bw, h - 2 * bw, zoom, focus).convert('RGB')
            if grey:
                ph = Image.blend(ph.convert('L').convert('RGB'), ph, 0.12)
            out = Image.new('RGBA', (w, h), border + (255,))
            out.paste(ph, (bw, bw))
            return out
        return self._tex(('ph', key, w, h, border, grey, zoom), make)

    def flip(self, t, at, dur=0.55):
        """A card turning over at `at`: (extra yaw, True once its other side shows)."""
        u = prog(t, at, dur)
        if u <= 0 or u >= 1:
            return 0.0, u >= 1
        e = u * u * (3 - 2 * u)
        return (e * math.pi if e < 0.5 else (e - 1) * math.pi), e >= 0.5

    def heading(self, im, d, txt, y, q, col=GOLD, size=58):
        """A scene's small title: a red tab with the words, sliding in."""
        if not txt or q <= 0.01:
            return
        f, ls = lines_of(txt, 'h', size, 860, 1, 34)
        w = tw(ls[0], f) + 76
        x = X0 - (1 - q) * 300
        h = f.size + 38
        d.polygon([(x, y), (x + w, y), (x + w - 24, y + h), (x, y + h)], fill=A(RED, q))
        d.rectangle((x, y, x + 12, y + h), fill=A(GOLD, q))
        d.text((x + 34, y + h / 2), ls[0], font=f, fill=A(WHITE, q), anchor='lm')

    def note(self, d, key, x, y, q):
        """'फ़ाइल फ़ोटो' on a place photo that is shown as a picture of its own: it was not taken at this event."""
        lab = (self.spec.get('photos', {}).get(key) or {}).get('name', '')
        txt = f'फ़ाइल फ़ोटो: {lab}' if lab else 'फ़ाइल फ़ोटो'
        f = F('b', 30)
        w = tw(txt, f) + 32
        d.rectangle((x, y, x + w, y + 46), fill=(0, 0, 0, int(170 * q)))
        d.text((x + 16, y + 23), txt, font=f, fill=A(WHITE, q), anchor='lm')

    def name_bar(self, d, name, role, y, q, col=GOLD):
        f, ls = lines_of(name, 'h', 78, 900, 1, 48)
        fr = F('b', 40)
        w = max(tw(ls[0], f), tw(role or '', fr)) + 96
        h = 172 if role else 116
        x = X0 - (1 - q) * 400
        d.rectangle((x, y, x + w, y + h), fill=(6, 14, 34, int(228 * q)))
        d.rectangle((x, y, x + 14, y + h), fill=A(col, q))
        d.text((x + 42, y + 58), ls[0], font=f, fill=A(col, q), anchor='lm')
        if role:
            d.text((x + 42, y + 132), role, font=fr, fill=A(WHITE, q), anchor='lm')
        return h

    def hero(self, im, key, t, a, b, bottom=1010, q=1.0):
        """A person across the full width, from the top of the screen, melting into the dark lower part."""
        h = bottom
        ph = self._cover(key, self.W, h, 1.12)
        u = clamp((t - a) / max(0.1, b - a))
        z = 1.0 - 0.05 * u - (0.13 * eo(prog(t, a + (b - a) * 0.55, 0.3)) if b - a > 4 else 0)  # the camera jumps closer half way
        w_, h_ = self.W * 1.10 * z, h * 1.10 * z
        ox, oy = (ph.width - w_) / 2, max(0.0, min((ph.height - h_) * (0.10 + 1.4 * (1 - z)), ph.height - h_))
        pic = ph.resize((self.W, h), Image.BILINEAR, (ox, oy, ox + w_, oy + h_))
        m = self._tex(('hero', h), lambda: Image.fromarray(np.repeat((np.clip((1 - np.linspace(0, 1, h)[:, None]) / 0.34, 0, 1) * np.clip(np.linspace(0, 1, h)[:, None] / 0.10 + 0.35, 0, 1) * 255).astype(np.uint8), self.W, 1), 'L'))
        if q < 1:
            m = m.point(lambda v: int(v * q))
        im.paste(pic, (0, 0), m)

    # ================= scenes =================
    def g_hook(self, im, d, t, a, b, sc):
        """The number (or the shock line) in 3D over the place, then the main person large with the hook lines."""
        self._im = im
        tt, dur = t - a, b - a
        num, seq = sc.get('number'), sc.get('seq')
        split = sc.get('split') or (min(2.3, dur * 0.40) if (num or seq) else 0)
        self.backdrop(im, t, a, b, sc, 0.22 if tt < split else 0.58)
        d = ImageDraw.Draw(im, 'RGBA')
        if (num or seq) and tt < split:
            if seq:
                k = min(len(seq) - 1, int(tt / (split / len(seq))))
                val, lab, t0 = str(seq[k][0]), seq[k][1], a + k * split / len(seq)
            else:
                val, lab, t0 = str(num), sc.get('label', ''), a
            size = 400
            while size > 130 and tw(val, F('o7' if val.isdigit() else 'h', size)) > 930:
                size -= 14
            p = eo(prog(t, t0, 0.35))
            self.text3d(im, val, size, (540, 640), GOLD, (168, 92, 0), 34, rot=(1 - p) * 1.2 + 0.16 * math.sin((t - t0) * 1.7), scale=0.55 + 0.45 * p + 0.04 * (t - t0), alpha=p)
            q = eo(prog(t, t0 + 0.12, 0.3))
            if lab:
                f, ls = lines_of(lab, 'h', 96, 880, 2, 56)
                tex = self._tex(('hk', lab), lambda: self._words(ls, f, 960, RED))
                self.slab(im, tex, 540, 990 + (1 - q) * 160, yaw=-0.10 + 0.05 * math.sin(t * 1.3), pitch=0.05, depth=40, alpha=q)
            if tt < 0.12:
                d.rectangle((0, 0, self.W, self.H), fill=(255, 255, 255, int(170 * (1 - tt / 0.12))))
            return
        t1 = a + split
        ph = sc.get('photo')
        q = eo(prog(t, t1, 0.4))
        lines = [l for l in (sc.get('lines') or [sc.get('text', '')]) if l][:3]
        if self.has(ph):
            if self.card_only(ph):
                self.placard(im, ph, t, t1, q, 540, 560, 560, 640)
            else:
                self.hero(im, ph, t, t1, b, 1120, q)
            d = ImageDraw.Draw(im, 'RGBA')
            p = self.spec.get('photos', {}).get(ph) or {}
            self.name_bar(d, p.get('name', ''), p.get('role', ''), 850, eo(prog(t, t1 + 0.25, 0.4)))
            y0 = 1052
        else:
            y0 = 420
        y = y0
        for i, ln in enumerate(lines):
            big = i == len(lines) - 1
            f, ls = lines_of(ln, 'h', (112 if big else 72) if self.has(ph) else (150 if big else 104), 940, 2 if not self.has(ph) else 1)
            r = eo(prog(t, t1 + 0.35 + i * 0.4, 0.35))
            for l in ls:
                d.text((X0 + (1 - r) * 90, y), l, font=f, fill=A(GOLD if big else WHITE, r), anchor='la', stroke_width=5, stroke_fill=(0, 0, 0, int(255 * r)))
                y += f.size * 1.32
            y += 10

    @staticmethod
    def _words(ls, f, w, col, ink=WHITE, pad=40):
        h = int(len(ls) * f.size * 1.3 + pad * 1.6)
        im = Image.new('RGBA', (w, h), col + (255,))
        d = ImageDraw.Draw(im)
        d.rectangle((0, 0, w, 6), fill=(255, 255, 255, 120))
        for i, l in enumerate(ls):
            d.text((w / 2, pad * 0.8 + (i + 0.5) * f.size * 1.3), l, font=f, fill=ink, anchor='mm')
        return im

    def g_teaser(self, im, d, t, a, b, sc):
        """The place as a turning 3D picture, the fact under it, and the question the end answers, on screen from the start."""
        self._im = im
        al = fadein_out(t, a, b, 0.3, 0.25)
        self.backdrop(im, t, a, b, sc, 0.74, label=False)
        key = sc.get('bg') if self.has(sc.get('bg')) else sc.get('photo') if self.has(sc.get('photo')) else None
        p = eo(prog(t, a + 0.05, 0.6)) * al
        y = 560
        if key:
            w, h = (930, 560) if key[0] in 'bcg' else (560, 660)
            turned, back = self.flip(t, a + (b - a) * 0.52) if key[0] == 'b' else (0.0, False)
            tex = self.photo_tex(key, w, h, WHITE, 12, focus=0.55 if back else 0.3, zoom=1.9 if back else 1.0)  # a close-up on its other side
            y = TOP + h / 2 + 24
            self.slab(im, tex, 540, y - (1 - p) * 500, yaw=turned + 0.34 * (1 - p) + 0.20 * math.cos((t - a) * 0.55), pitch=0.04, depth=44, alpha=p, edge=(200, 206, 220))
            d = ImageDraw.Draw(im, 'RGBA')
            if key.startswith('b') and not turned:
                self.note(d, key, X0 + 40, y + h / 2 - 84, p)
            y += h / 2 + 54
        else:
            self.text3d(im, '?', 620, (540, 600), GOLD, (150, 90, 0), 46, rot=math.sin((t - a) * 1.4) * 0.8, scale=0.6 + 0.4 * p, alpha=p)
            d = ImageDraw.Draw(im, 'RGBA')
            y = 900
        self.heading(im, d, sc.get('title', ''), y, eo(prog(t, a + 0.3, 0.4)) * al, size=66)
        ta = a + 1.1
        q = eo(prog(t, ta, 0.45)) * al
        lab = sc.get('teaser', '')
        if lab and q > 0.01:
            room = BOT - (y + 130)
            f, ls = lines_of(lab, 'h', 92, 740 if key else 860, 2 if room < 330 else 3, 48)
            face = self._tex(('tz', lab), lambda: self._words(ls, f, 800 if key else 940, GOLD, INK, 44))
            cy = y + 130 + min(room / 2, face.height / 2 + 20)
            self.slab(im, face, (454 if key else 540) - (1 - q) * 700, cy, yaw=0.16 + 0.06 * math.sin(t * 1.6), pitch=-0.03, depth=40, alpha=q, edge=(150, 92, 0))
            if key:
                self.text3d(im, '?', 300, (944, cy), WHITE, (120, 130, 155), 26, rot=math.sin((t - ta) * 2.0) * 0.8, scale=0.6 + 0.4 * q, alpha=q)

    def g_change(self, im, d, t, a, b, sc):
        """One person out, another in: two large portraits, the first turning grey and away, the second coming forward."""
        self._im = im
        al = fadein_out(t, a, b, 0.3, 0.25)
        self.backdrop(im, t, a, b, sc, 0.46)
        d = ImageDraw.Draw(im, 'RGBA')
        self.heading(im, d, sc.get('title', ''), TOP + 6, eo(prog(t, a, 0.4)) * al, size=62)
        ph = self.spec.get('photos', {})
        mid = a + min(1.5, (b - a) * 0.3)
        turn = eo(prog(t, mid, 0.6))
        for side, k, lab, col in ((0, sc.get('from'), sc.get('from_label', ''), RED), (1, sc.get('to'), sc.get('to_label', ''), GOLD)):
            info = sc.get('from_info' if side == 0 else 'to_info') or ph.get(k) or {}
            q = (eo(prog(t, a + 0.1, 0.5)) if side == 0 else eo(prog(t, mid, 0.55))) * al
            if q <= 0.01:
                continue
            w, h = 456, 600
            cx = 286 if side == 0 else 794
            sc_ = (1 - 0.10 * turn) if side == 0 else 0.9 + 0.1 * turn
            if self.has(k):
                tex = self.photo_tex(k, w, h, (150, 156, 170) if side == 0 and turn > 0.5 else col, 12, grey=side == 0 and turn > 0.5)
            else:
                f, ls = lines_of(info.get('name', ''), 'h', 84, w - 60, 4, 44)
                tex = self._tex(('nm', side, info.get('name', '')), lambda: self._name_card(ls, f, w, h, col))
            yaw = (0.10 + 0.30 * turn) if side == 0 else (-0.62 * (1 - q) - 0.12)
            self.slab(im, tex, cx + (0 if side == 0 else (1 - q) * 500), 690, yaw=yaw + 0.03 * math.sin(t * 1.1 + side), depth=40, scale=sc_, alpha=q, edge=(110, 116, 132) if side == 0 else (150, 92, 0))
            d = ImageDraw.Draw(im, 'RGBA')
            f, ls = lines_of(info.get('name', '') if self.has(k) else info.get('role', ''), 'h' if self.has(k) else 'b', 54, 470, 2, 34)
            for i, l in enumerate(ls):
                d.text((cx, 1050 + i * f.size * 1.25), l, font=f, fill=A(WHITE, q), anchor='mm', stroke_width=4, stroke_fill=(0, 0, 0, int(255 * q)))
            yl = 1050 + len(ls) * f.size * 1.25 + 28
            fl, l2 = lines_of(lab, 'h', 48, 430, 2, 32)
            r = q if side == 1 else turn * al
            if r > 0.01 and l2:
                wl = max(tw(l, fl) for l in l2) + 48
                hl = len(l2) * fl.size * 1.25 + 30
                d.rounded_rectangle((cx - wl / 2, yl - 24, cx + wl / 2, yl - 24 + hl), 14, fill=A(col, r))
                for i, l in enumerate(l2):
                    d.text((cx, yl - 24 + 15 + (i + 0.5) * fl.size * 1.25), l, font=fl, fill=A(WHITE if col == RED else INK, r), anchor='mm')
        r = eo(prog(t, mid + 0.1, 0.4)) * al
        if r > 0:
            x = 540 + 14 * math.sin(t * 5)
            pts = [(-70, -30), (10, -30), (10, -72), (86, 0), (10, 72), (10, 30), (-70, 30)]
            for k_ in range(12, -1, -1):
                d.polygon([(x + px * r + k_, 690 + py * r + k_) for px, py in pts], fill=A(WHITE if k_ == 0 else (120, 14, 28), r))

    @staticmethod
    def _name_card(ls, f, w, h, col):
        im = Tall.panel(w, h, bar=col)
        d = ImageDraw.Draw(im)
        for i, l in enumerate(ls):
            d.text((w / 2, h / 2 + (i - (len(ls) - 1) / 2) * f.size * 1.3), l, font=f, fill=WHITE, anchor='mm')
        return im

    def g_headline(self, im, d, t, a, b, sc):
        self._im = im
        al = fadein_out(t, a, b, 0.3, 0.25)
        bg = self.backdrop(im, t, a, b, sc, 0.34)
        d = ImageDraw.Draw(im, 'RGBA')
        self.heading(im, d, sc.get('kicker', ''), TOP + 30, eo(prog(t, a, 0.4)) * al)
        f, ls = lines_of(sc.get('title', ''), 'h', 124, 880, 4, 62)
        fs, sub = lines_of(sc.get('sub', ''), 'b', 54, 880, 3, 38) if sc.get('sub') else (None, [])

        def make():
            h = int(70 + len(ls) * f.size * 1.3 + (30 + len(sub) * fs.size * 1.35 if sub else 0) + 50)
            p = self.panel(972, h, bar=GOLD)
            q = ImageDraw.Draw(p)
            y = 50
            for i, l in enumerate(ls):
                q.text((54, y), l, font=f, fill=GOLD if i == 0 else WHITE, anchor='la')
                y += f.size * 1.3
            y += 22
            for l in sub:
                q.text((54, y), l, font=fs, fill=(214, 224, 242), anchor='la')
                y += fs.size * 1.35
            return p
        tex = self._tex(('hd', sc.get('title'), sc.get('sub')), make)
        p = eo(prog(t, a + 0.15, 0.55)) * al
        cy = max(TOP + 160 + tex.height / 2, BOT - 40 - tex.height / 2) if bg else (TOP + BOT) / 2 + 50
        self.slab(im, tex, 540, cy + (1 - p) * 420, yaw=-0.09 + 0.10 * math.sin((t - a) * 0.6), pitch=-0.35 * (1 - p), depth=50, alpha=p)

    def g_number(self, im, d, t, a, b, sc):
        self._im = im
        al = fadein_out(t, a, b, 0.3, 0.25)
        self.backdrop(im, t, a, b, sc, 0.50)
        d = ImageDraw.Draw(im, 'RGBA')
        self.heading(im, d, sc.get('kicker', ''), TOP + 20, eo(prog(t, a, 0.4)) * al)
        val = str(sc.get('value', ''))
        size = 400
        while size > 120 and tw(val, F('o7' if val.isdigit() else 'h', size)) > 930:
            size -= 14
        p = eo(prog(t, a + 0.1, 0.5)) * al
        self.text3d(im, val, size, (540, 610), GOLD, (168, 92, 0), 38, rot=(1 - p) * 1.5 + 0.22 * math.sin((t - a) * 1.1), scale=0.5 + 0.5 * p, alpha=p)
        lab = sc.get('label', '')
        d = ImageDraw.Draw(im, 'RGBA')
        f, ls = lines_of(lab, 'h', 74, 920, 2, 44)
        for i, l in enumerate(ls):
            d.text((540, 850 + i * f.size * 1.25), l, font=f, fill=A(WHITE, p), anchor='mm', stroke_width=5, stroke_fill=(0, 0, 0, int(255 * p)))
        self.rows(im, t, a, b, sc.get('lines') or ([sc['sub']] if sc.get('sub') else []), sc.get('line_times'), 860 + len(ls) * f.size * 1.25, BOT, al, number=False)

    def rows(self, im, t, a, b, items, times, y0, y1, al, number=True):
        """Facts as 3D slabs from alternate sides, filling the height they are given."""
        items = [x for x in items if x][:4]
        if not items:
            return
        gap = 34
        h = int(min(300, (y1 - y0 - gap * (len(items) - 1) - 20) / len(items)))
        for i, txt in enumerate(items):
            t0 = a + (times[i] + 0.1 if times and i < len(times) else 0.4 + i * 0.7)
            q = eo(prog(t, t0, 0.5)) * al
            if q <= 0.01:
                continue

            def make(i=i, txt=txt):
                p = self.panel(960, h, bar=RED if i % 2 == 0 else GOLD)
                e = ImageDraw.Draw(p)
                left = 54
                if number:
                    e.text((92, h / 2), str(i + 1), font=F('o7', min(150, int(h * 0.62))), fill=GOLD, anchor='mm')
                    left = 176
                f, ls = lines_of(txt, 'h', 80, 960 - left - 36, 2 if h >= 170 else 1, 40)
                for j, l in enumerate(ls):
                    e.text((left, h / 2 + (j - (len(ls) - 1) / 2) * f.size * 1.28), l, font=f, fill=WHITE, anchor='lm')
                return p
            tex = self._tex(('row', txt, i, h, number), make)
            way = 1 if i % 2 == 0 else -1
            cy = y0 + h / 2 + i * (h + gap)
            self.slab(im, tex, 540 - way * (1 - q) * 900, cy, yaw=way * (0.9 * (1 - q) + 0.10) + 0.03 * math.sin(t * 1.2 + i), pitch=0.02, depth=36, scale=0.985, alpha=q, edge=(140, 16, 32) if i % 2 == 0 else (150, 92, 0))

    def g_points(self, im, d, t, a, b, sc):
        """The facts on slabs under a picture of the place or thing they are about."""
        self._im = im
        al = fadein_out(t, a, b, 0.3, 0.25)
        bg = self.backdrop(im, t, a, b, sc, 0.74 if len(sc.get('points', [])) <= 2 and self.has(sc.get('bg')) else 0.5, label=False)
        bg = bg and not ((self.spec.get('photos') or {}).get(sc.get('bg')) or {}).get('frames')
        pts = sc.get('points', [])[:4]
        y = TOP + 20
        if bg and len(pts) <= 2:
            p = eo(prog(t, a, 0.55)) * al
            tm = sc.get('times') or []
            turned, back = self.flip(t, a + (tm[1] if len(tm) > 1 else (b - a) * 0.5))
            tex = self.photo_tex(sc['bg'], 960, 430, WHITE, 10, focus=0.55 if back else 0.42, zoom=1.8 if back else 1.0)
            self.slab(im, tex, 540, TOP + 222 - (1 - p) * 420, yaw=turned - 0.10 + 0.14 * math.sin((t - a) * 0.5), depth=40, alpha=p, edge=(200, 206, 220))
            if not turned:
                self.note(ImageDraw.Draw(im, 'RGBA'), sc['bg'], X0 + 44, TOP + 24, p)
            y = TOP + 470
        d = ImageDraw.Draw(im, 'RGBA')
        self.heading(im, d, sc.get('title', ''), y, eo(prog(t, a + 0.1, 0.4)) * al)
        self.rows(im, t, a, b, pts, sc.get('times'), y + 126, BOT, al)

    def g_timeline(self, im, d, t, a, b, sc):
        """The dates as 3D milestones along a road that runs into the distance; the camera drives to the last one."""
        self._im = im
        al = fadein_out(t, a, b, 0.3, 0.25)
        self.backdrop(im, t, a, b, sc, 0.40)
        d = ImageDraw.Draw(im, 'RGBA')
        items = sc.get('items', [])[:3]
        n = max(1, len(items))
        hor, foot = 400.0, 1500.0
        go = eio(prog(t, a + 0.2, max(1.0, (b - a) * 0.62)))
        # the road
        w0, w1 = 26, 620
        d.polygon([(540 - w0, hor), (540 + w0, hor), (540 + w1, foot), (540 - w1, foot)], fill=(14, 26, 54, int(215 * al)))
        for sx in (-1, 1):
            d.line([(540 + sx * w0, hor), (540 + sx * w1, foot)], fill=A(GOLD, al), width=7)
        for i in range(14):
            z = ((i / 14.0) - (t - a) * 0.10 - go * 0.6) % 1.0
            y0_, y1_ = hor + (foot - hor) * z ** 2.2, hor + (foot - hor) * min(1.0, z + 0.035) ** 2.2
            k0, k1 = (y0_ - hor) / (foot - hor), (y1_ - hor) / (foot - hor)
            d.polygon([(540 - 16 * k0, y0_), (540 + 16 * k0, y0_), (540 + 16 * k1, y1_), (540 - 16 * k1, y1_)], fill=(255, 255, 255, int(200 * al * min(1, z * 3))))
        self.heading(im, d, sc.get('kicker', ''), TOP + 10, eo(prog(t, a, 0.4)) * al)
        step = (BOT - 400) / n
        for i, it in enumerate(items):
            q = eo((go - i / n) / 0.22 + (0.4 if i == 0 else 0)) * al
            if q <= 0.01:
                continue
            last = i == n - 1
            h = int(min(330, step - 54))

            def make(it=it, last=last, h=h):
                p = self.panel(850, h, bar=GOLD if last else RED)
                e = ImageDraw.Draw(p)
                f1, l1 = lines_of(it.get('date', ''), 'h', 100, 770, 1, 50)
                f2, l2 = lines_of(it.get('text', ''), 'h', 64, 770, 2 if h > 240 else 1, 40)
                tot = f1.size * 1.3 + len(l2) * f2.size * 1.25
                y = (h - tot) / 2
                e.text((52, y + f1.size * 0.62), l1[0] if l1 else '', font=f1, fill=GOLD if last else WHITE, anchor='lm')
                for j, l in enumerate(l2):
                    e.text((52, y + f1.size * 1.3 + (j + 0.5) * f2.size * 1.25), l, font=f2, fill=WHITE, anchor='lm')
                return p
            tex = self._tex(('tl', i, it.get('date'), h), make)
            cy = 400 + step * (i + 0.5)
            way = -1 if i % 2 == 0 else 1
            self.slab(im, tex, 540 + way * 44, cy - (1 - q) * 260, yaw=way * 0.17 + 0.03 * math.sin(t + i), pitch=0.03, depth=54, scale=0.35 + 0.65 * q, alpha=q, edge=(150, 92, 0) if last else (140, 16, 32))

    def g_person(self, im, d, t, a, b, sc):
        self._im = im
        al = fadein_out(t, a, b, 0.3, 0.25)
        self.backdrop(im, t, a, b, sc, 0.6)
        ph = sc.get('photo')
        lines = [l for l in sc.get('lines', []) if l][:3]
        if self.has(ph):
            if self.card_only(ph):
                self.placard(im, ph, t, a, eo(prog(t, a, 0.5)) * al, 540, 520, 500, 560)
                y = 830
            else:
                self.hero(im, ph, t, a, b, 1040, al)
                y = 760
        else:
            y = TOP + 60
        d = ImageDraw.Draw(im, 'RGBA')
        h = self.name_bar(d, sc.get('name', ''), sc.get('title', ''), y, eo(prog(t, a + 0.15, 0.4)) * al)
        self.rows(im, t, a + 0.3, b, lines, None, y + h + 40, BOT, al, number=False)

    def g_quote(self, im, d, t, a, b, sc):
        """The speaker large, their words on a slab below; quotation marks only around words the story quotes exactly."""
        self._im = im
        al = fadein_out(t, a, b, 0.3, 0.25)
        self.backdrop(im, t, a, b, sc, 0.6)
        exact = sc.get('exact', True)
        accent = RED if exact else GOLD
        ph = sc.get('photo')
        txt = str(sc.get('quote', '')).replace('|', ' ')
        if exact:
            txt = f'“{txt}”'
        side = self.has(ph) and self.card_only(ph)
        if side:
            self.placard(im, ph, t, a, eo(prog(t, a + 0.05, 0.55)) * al, 316, 690, 500, 600, (150, 92, 0) if not exact else (120, 14, 28), accent)
            r_ = eo(prog(t, a + 0.3, 0.45)) * al
            self.text3d(im, '“' if exact else '?', 330, (800, 480), accent, tuple(int(c * 0.5) for c in accent), 30, rot=0.5 * math.sin((t - a) * 1.2), alpha=r_)
            d = ImageDraw.Draw(im, 'RGBA')
            f, ls = lines_of(sc.get('name', ''), 'h', 88, 410, 3, 48)
            for i, l in enumerate(ls):
                d.text((616 + (1 - r_) * 120, 700 + i * f.size * 1.25), l, font=f, fill=A(WHITE, r_), anchor='lm', stroke_width=4, stroke_fill=(0, 0, 0, int(255 * r_)))
            d.text((616 + (1 - r_) * 120, 700 + len(ls) * f.size * 1.25), sc.get('title', ''), font=F('b', 44), fill=A(GOLD, r_), anchor='lm', stroke_width=3, stroke_fill=(0, 0, 0, int(255 * r_)))
            ny = 1030
        elif self.has(ph):
            self.hero(im, ph, t, a, b, 1040, al)
            ny = 740
        else:
            self.text3d(im, '“', 700, (300, 640), accent, tuple(int(c * 0.5) for c in accent), 44, rot=0.25 + 0.3 * math.sin((t - a) * 0.8), alpha=al * 0.9)
            ny = 640
        d = ImageDraw.Draw(im, 'RGBA')
        h = -14 if side else self.name_bar(d, sc.get('name', ''), sc.get('title', ''), ny, eo(prog(t, a + 0.1, 0.4)) * al, WHITE)
        self.heading(im, d, sc.get('kicker', ''), TOP + 6, eo(prog(t, a, 0.4)) * al)
        top = ny + h + 44
        # The second thing they said takes the slab over when the narrator gets there.
        turn = a + (b - a) * 0.56
        part = 0
        if sc.get('more') and t >= turn:
            part, txt = 1, f"“{sc['more']}”" if exact else str(sc['more'])
        room = BOT - top
        big = 104
        while True:
            f, ls = lines_of(txt, 'h', big, 850, 4, 44)
            if len(ls) * f.size * 1.3 + 70 <= room or big <= 44:
                break
            big -= 6
        q = eo(prog(t, turn if part else a + 0.35, 0.55)) * al

        def make():
            hh = int(max(len(ls) * f.size * 1.3 + 70, min(room - 10, 300)))
            p = self.panel(972, hh, light=True, bar=accent)
            e = ImageDraw.Draw(p)
            for i, l in enumerate(ls):
                e.text((60, hh / 2 + (i - (len(ls) - 1) / 2) * f.size * 1.3), l, font=f, fill=INK, anchor='lm')
            return p
        tex = self._tex(('qt', txt), make)
        self.slab(im, tex, 540, top + tex.height / 2 + (1 - q) * 300, yaw=0.08 * math.sin((t - a) * 0.7), pitch=-0.5 * (1 - q), depth=46, alpha=q, edge=(120, 14, 28) if exact else (150, 92, 0))

    def g_map(self, im, d, t, a, b, sc):
        """The state as a thick 3D plate across the screen; each place drops in as a large pin when it is named."""
        if not self.region:
            return self.g_points(im, d, t, a, b, {**sc, 'points': [p.get('hi', '') for p in sc.get('places', [])]})
        self._im = im
        al = fadein_out(t, a, b, 0.3, 0.25)
        self.backdrop(im, t, a, b, sc, 0.70)
        d = ImageDraw.Draw(im, 'RGBA')
        ring = [self.to3(lo, la) for lo, la in self.map3d_geom()[0]]
        xs, zs = [p[0] for p in ring], [p[1] for p in ring]
        span = max(max(xs) - min(xs), (max(zs) - min(zs)) * 0.92) or 1
        mx, mz = (max(xs) + min(xs)) / 2, (max(zs) + min(zs)) / 2
        intro = eo(prog(t, a, 1.1))
        D = 3.4
        P0 = self.cam(540, 800, 860 / span * D, D, -0.22 + 0.34 * clamp((t - a) / max(0.1, b - a)), 0.35 + 0.72 * intro)

        def P(x, y, z):
            return P0(x - mx, y, z - mz)

        hgt = 0.11 * span * intro
        top = [P(x, hgt, z) for x, z in ring]
        bot = [P(x, 0, z) for x, z in ring]
        aa = int(255 * al * min(1, intro * 2))
        quads = []
        for i in range(len(ring)):
            j = (i + 1) % len(ring)
            ex, ez = ring[j][0] - ring[i][0], ring[j][1] - ring[i][1]
            n = math.hypot(ex, ez) or 1
            lg = 0.55 + 0.45 * max(0, (-ez / n * 0.5 + ex / n * 0.85))
            quads.append(((top[i][2] + top[j][2]) / 2, lg, (top[i][:2], top[j][:2], bot[j][:2], bot[i][:2])))
        for _, lg, q in sorted(quads, key=lambda q: -q[0]):
            d.polygon(q, fill=(int(150 * lg), int(18 * lg), int(34 * lg), aa))
        tp = [p[:2] for p in top]
        d.polygon(tp, fill=(30, 70, 148, aa))
        d.line(tp + [tp[0]], fill=(255, 210, 120, aa), width=5, joint='curve')
        self.heading(im, d, sc.get('title', ''), TOP + 10, eo(prog(t, a, 0.4)) * al)
        places = [(pl, self.gaz.get(str(pl.get('en', '')).lower())) for pl in sc.get('places', [])[:6]]
        places = [(pl, g) for pl, g in places if g]
        step = max(0.5, (b - a - 1.8) / max(1, len(places)))
        boxes, tags = [], []
        for i, (pl, g) in enumerate(places):
            q = eo(prog(t, a + 0.7 + i * step, 0.4)) * al
            if q <= 0.01:
                continue
            x, z = self.to3(g[0], g[1])
            fx, fy, _ = P(x, hgt, z)
            col = RED if i % 2 == 0 else GOLD
            f = F('h', 62)
            w = tw(pl['hi'], f) + 52
            by = fy - 130 - (1 - q) * 160
            lx = min(max(fx - w / 2, 40), 1040 - w)
            while any(lx < bx1 and lx + w > bx0 and by - 100 < b1 and by > b0 for bx0, b0, bx1, b1 in boxes):
                by -= 108
            boxes.append((lx, by - 100, lx + w, by))
            tags.append((lx, by, w, col, f, pl['hi'], q))
            rr = 26 + 10 * math.sin(t * 4 + i)
            d.ellipse((fx - rr, fy - rr * 0.5, fx + rr, fy + rr * 0.5), outline=A(WHITE, q), width=5)
            d.line((fx, by, fx, fy), fill=A(WHITE, q), width=7)
        for lx, by, w, col, f, name, q in tags:                  # the labels over all the pins
            for o in range(10, -1, -2):
                d.rectangle((lx + o, by - 100 + o, lx + w + o, by + o), fill=A(tuple(int(c * 0.5) for c in col) if o else col, q))
            d.text((lx + w / 2, by - 50), name, font=f, fill=A(WHITE if col == RED else INK, q), anchor='mm')

    def g_bars(self, im, d, t, a, b, sc):
        """The comparison as thick 3D columns from the lower edge to the title, values exactly as in the story."""
        self._im = im
        al = fadein_out(t, a, b, 0.3, 0.25)
        self.backdrop(im, t, a, b, sc, 0.62)
        d = ImageDraw.Draw(im, 'RGBA')
        self.heading(im, d, sc.get('title', ''), TOP + 10, eo(prog(t, a, 0.4)) * al)
        items = sc.get('items', [])[:4]
        if not items:
            return
        mx = max(float(i['value']) for i in items) or 1
        n = len(items)
        slot = 960 / n
        w = min(250, slot * 0.62)
        base, full, dep = 1200, 640, 60
        sway = 0.5 + 0.35 * math.sin((t - a) * 0.8)
        d.polygon([(40, base), (1040, base), (1000, base - dep), (80, base - dep)], fill=(255, 255, 255, int(36 * al)))
        d.rectangle((40, base, 1040, base + 14), fill=(255, 255, 255, int(70 * al)))
        for i, it in enumerate(items):
            q = eo(prog(t, a + 0.3 + i * 0.45, 0.9))
            if q <= 0.01:
                continue
            col = RED if it.get('hi') else (46, 104, 206)
            h = max(16, full * float(it['value']) / mx) * q
            x = 60 + slot * (i + 0.5) - w / 2 - dep * 0.3
            dx, dy = dep * sway, dep * 0.6
            lt = tuple(min(255, int(c * 1.0 + 50)) for c in col)
            dk = tuple(int(c * 0.55) for c in col)
            d.polygon([(x + w, base), (x + w + dx, base - dy), (x + w + dx, base - h - dy), (x + w, base - h)], fill=A(dk, al))
            d.polygon([(x, base - h), (x + dx, base - h - dy), (x + w + dx, base - h - dy), (x + w, base - h)], fill=A(lt, al))
            d.rectangle((x, base - h, x + w, base), fill=A(col, al))
            d.rectangle((x, base - h, x + 10, base), fill=A(lt, al * 0.7))
            cx = x + w / 2 + dx / 2
            f, ls = lines_of(str(it.get('show') or it['value']), 'h', 104, slot - 16, 1, 44)
            d.text((cx, base - h - dy - 66), ls[0], font=f, fill=A(GOLD if it.get('hi') else WHITE, al * q), anchor='mm', stroke_width=5, stroke_fill=(0, 0, 0, int(255 * al * q)))
            f, ls = lines_of(it.get('label', ''), 'h', 60, slot - 20, 2, 34)
            for j_, l in enumerate(ls):
                d.text((x + w / 2, base + 62 + j_ * f.size * 1.2), l, font=f, fill=A(WHITE, al * q), anchor='mm')

    def g_poll(self, im, d, t, a, b, sc):
        """The question on a slab over the place, two 3D buttons, then comment and subscribe."""
        self._im = im
        al = fadein_out(t, a, b, 0.3, 0.2)
        self.backdrop(im, t, a, b, sc, 0.36)
        d = ImageDraw.Draw(im, 'RGBA')
        self.heading(im, d, 'आपकी राय', TOP + 10, eo(prog(t, a, 0.4)) * al)
        qtxt = str(sc.get('question', '')).replace('|', ' ')
        f, ls = lines_of(qtxt, 'h', 104, 860, 3, 56)

        def make():
            h = int(len(ls) * f.size * 1.3 + 90)
            p = self.panel(972, h, light=True, bar=RED)
            e = ImageDraw.Draw(p)
            for i, l in enumerate(ls):
                e.text((494, h / 2 + (i - (len(ls) - 1) / 2) * f.size * 1.3), l, font=f, fill=INK, anchor='mm')
            return p
        tex = self._tex(('pq', qtxt), make)
        p = eo(prog(t, a + 0.1, 0.5)) * al
        cy = TOP + 150 + tex.height / 2
        self.slab(im, tex, 540, cy, yaw=0.7 * (1 - p) + 0.07 * math.sin((t - a) * 0.8), depth=46, alpha=p)
        yb = cy + tex.height / 2 + 130
        for i, lab in enumerate(sc.get('options', ['हां', 'नहीं'])[:2]):
            q = eo(prog(t, a + 0.7 + i * 0.2, 0.4)) * al
            col = (22, 140, 72) if i == 0 else RED
            face = self._tex(('pb', lab, i), lambda lab=lab, col=col: self._words([lab], F('h', 104), 440, col))
            self.slab(im, face, 292 if i == 0 else 788, yb + (1 - q) * 240, yaw=(0.16 if i == 0 else -0.16) + 0.05 * math.sin(t * 2.2 + i * 2), pitch=0.05 * math.sin(t * 2 + i), depth=56, scale=1 + 0.03 * math.sin(t * 5 + i * 2), alpha=q, edge=tuple(int(c * 0.55) for c in col))
        d = ImageDraw.Draw(im, 'RGBA')
        yc = yb + 140
        q = eo(prog(t, a + min(2.0, (b - a) * 0.3), 0.4)) * al
        if q > 0:
            fl = F('h', 54)
            lab = 'अपनी राय कमेंट में लिखिए'
            w = tw(lab, fl) + 150
            x = 540 - w / 2
            d.rounded_rectangle((x, yc, x + w, yc + 104), 24, fill=(255, 255, 255, int(240 * q)))
            d.rounded_rectangle((x + 32, yc + 28, x + 92, yc + 70), 9, fill=A(RED, q))
            d.polygon([(x + 44, yc + 70), (x + 60, yc + 70), (x + 42, yc + 88)], fill=A(RED, q))
            d.text((x + 116, yc + 52), lab, font=fl, fill=A(INK, q), anchor='lm')
        ts = a + min(3.4, (b - a) * 0.52)
        q = eo(prog(t, ts, 0.4)) * al
        if q > 0:
            ys = yc + 128
            clicked = t > ts + 1.2
            fl = F('h', 58)
            w = tw('सब्सक्राइब करें', fl) + 120
            x = 540 - w / 2 - 50
            d.rounded_rectangle((x, ys, x + w, ys + 104), 18, fill=A((90, 96, 110) if clicked else RED, q))
            d.text((x + w / 2, ys + 52), 'सब्सक्राइब्ड' if clicked else 'सब्सक्राइब करें', font=fl, fill=A(WHITE, q), anchor='mm')
            sw = math.sin((t - ts - 1.5) * 18) * 18 * math.exp(-max(0, t - ts - 1.5) * 2) if t > ts + 1.5 else 0
            self.bell(d, x + w + 90, ys + 52, 40, sw, A(WHITE, q))
