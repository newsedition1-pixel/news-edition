#!/usr/bin/env python3
"""One story as a TV-style news package with a studio anchor (owner 2 Jan 2027, with his own "Bangladesh News Package" as the
pattern: "news package aise ya isse accha bnaao ... is news format me anchor k saath").

  ians_tv.py plan.json out.mp4 [--tall]

16:9 (1920x1080) for YouTube's normal videos, --tall 9:16 (1080x1920) for Shorts and Reels, from the same plan. Running order,
as in his sample: a title, the anchor at her desk, footage that changes every few seconds with a lower third for each chapter,
the person concerned in their own voice with yellow Hindi subtitles, a screen of facts, what comes next, the anchor again and a
closing card; a ticker runs under everything. Better than the sample where it was weak: the title stands over the story's own
pictures, a fact screen is never empty and always has moving pictures on it, a share of a whole is drawn (403 squares, 44 lit),
and no clip stands between dark bars.

plan.json: {"title", "kicker", "topic", "date", "ticker": [...], "music"?, "scenes": [
  {"type": "title", "dur": 2.6, "shots": [SHOT...]},
  {"type": "anchor", "video": "a.mp4", "start"?, "end"?, "voice"?, "tag", "line", "text"?, "delay"?},
  {"type": "vo", "voice": "v.mp3", "text": "...", "shots": [SHOT...], "tag", "line"},
  {"type": "byte", "clip": "c.mp4", "start", "end", "tag": post, "line": name, "captions": [{"start", "end", "text"}], "focus"?, "zoom"?},
  {"type": "quote", ...as byte}: for a clip that is small or upright: the speaker in a window, the words large beside it,
  {"type": "share", "voice", "text", "title", "kicker", "whole": 403, "part": 44, "inner"?: 40,
                    "labels": {"whole", "part", "inner"?}, "at": {"part": s, "inner"?: s}},
  {"type": "board", "voice", "text", "title", "kicker", "points": [{"mark": "44" or "", "text", "at": s}], "shots": [SHOT...]},
  {"type": "words", "voice", "text", "kicker", "line", "soft": [SHOT...]}: the narrator's own words in large type, for a line with no picture that
                    is surely the right one,
  {"type": "end", "dur": 3}]}
"soft" (words, title and board): shots shown only as moving colour behind the letters, so blurred that nobody in them can be recognised.
SHOT: {"clip", "start", "end", "focus"?: [x, y] shares of the picture kept in view, "zoom"?: 1.0}. A clip's own sound is used only
in a byte; the narrator never talks over somebody else's voice. Times under "at" are seconds into the scene's voice.
No agency credit on screen (owner 30 Dec 2026). Everything is drawn in code.
"""
import json
import math
import os
import re
import subprocess
import sys

import numpy as np
from PIL import Image, ImageDraw

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
sys.path.insert(0, os.path.join(HERE, '..', 'package'))
from render4 import F, tw  # noqa: E402
from ians_story import phrases, seconds  # noqa: E402

FPS = 25
SR = 48000
RED, DRED = (200, 16, 30), (150, 10, 22)
NAVY, DEEP, PANEL = (8, 24, 62), (4, 12, 34), (13, 34, 84)
GOLD, WHITE, INK, SOFT = (255, 196, 26), (255, 255, 255), (12, 22, 48), (196, 210, 236)
FF = ['ffmpeg', '-y', '-v', 'error', '-nostdin']


def ease(x):
    x = max(0.0, min(1.0, x))
    return 1 - (1 - x) ** 3


# ---------------------------------------------------------------- drawing on a frame (numpy, H x W x 3)

class Sprite:
    """A picture with alpha, ready to be laid on a frame."""

    def __init__(self, img):
        a = np.asarray(img.convert('RGBA'), dtype=np.uint16)
        self.h, self.w = a.shape[:2]
        self.a = a[:, :, 3:4]
        self.rgb = a[:, :, :3] * self.a
        self.solid = bool((self.a == 255).all())

    def lay(self, frame, x, y, alpha=1.0, reveal=1.0):
        """reveal < 1 shows only the left share of the sprite (a wipe)."""
        H, W = frame.shape[:2]
        x, y = int(round(x)), int(round(y))
        x0, y0, x1, y1 = max(0, x), max(0, y), min(W, x + int(self.w * min(1.0, reveal))), min(H, y + self.h)
        if x1 <= x0 or y1 <= y0 or alpha <= 0.01:
            return
        sy, sx = slice(y0 - y, y1 - y), slice(x0 - x, x1 - x)
        under = frame[y0:y1, x0:x1]
        if alpha >= 0.99 and self.solid:
            under[:] = (self.rgb[sy, sx] // 255).astype(np.uint8)
            return
        k = int(256 * min(1.0, alpha))
        a = self.a[sy, sx].astype(np.uint32) * k // 256
        rgb = self.rgb[sy, sx].astype(np.uint32) * k // 256 if k < 256 else self.rgb[sy, sx]
        under[:] = ((rgb.astype(np.uint32) + under.astype(np.uint32) * (255 - a)) // 255).astype(np.uint8)


def canvas(w, h, fill=(0, 0, 0, 0)):
    img = Image.new('RGBA', (int(w), int(h)), fill)
    return img, ImageDraw.Draw(img)


def wrap(text, font, maxw):
    out, cur = [], ''
    for w in (text or '').split():
        t = (cur + ' ' + w).strip()
        if cur and tw(t, font) > maxw:
            out.append(cur)
            cur = w
        else:
            cur = t
    return out + ([cur] if cur else [])


def fit(text, sizes, maxw, most, kind='h'):
    """(font, lines, line height) at the largest size that fits; the text is never cut, a plan with too long a line is refused."""
    for size in sizes:
        font = F(kind, size)
        got = wrap(text, font, maxw)
        if len(got) <= most and all(tw(x, font) <= maxw for x in got):
            return font, got, int(size * 1.34)
    raise SystemExit(f'text too long for its place: {text}')


# ---------------------------------------------------------------- layout

class Wide:
    W, H, tall = 1920, 1080, False
    PIC = (0, 0, 1920, 1080)
    TICK = (1014, 66)
    LINE_Y, LINE_H = 874, 104
    CAP_Y = 800
    CAP_W = 1500


class Tall:
    W, H, tall = 1080, 1920, True
    PIC = (0, 150, 1080, 1290)
    TICK = (1664, 72)
    LINE_Y, LINE_H = 1330, 170
    CAP_Y = 1576
    CAP_W = 960


# ---------------------------------------------------------------- moving pictures

def probe(path):
    j = json.loads(subprocess.check_output(['ffprobe', '-v', 'error', '-show_entries', 'stream=codec_type,width,height:format=duration', '-of', 'json', path]))
    v = next(s for s in j['streams'] if s['codec_type'] == 'video')
    return int(v['width']), int(v['height']), float(j['format']['duration'])


class Film:
    """Shots one after another, each filling w x h (cropped around its focus, slowly pushed in), as frames."""

    def __init__(self, shots, w, h, need, soft=False):
        self.w, self.h, self.soft = w, h, soft
        self.shots, left, i = [], need, 0
        good = [s for s in shots if s['end'] - s['start'] >= 0.8]
        if not good:
            raise SystemExit('a scene has no pictures')
        while left > 0.001:
            s = good[i % len(good)]
            n = min(s['end'] - s['start'], left)
            if left - n < 0.9:  # no flash of a shot at the end: this one runs on if its clip allows it
                more = min(left, probe(s['clip'])[2] - s['start'] - 0.05)
                n = more if more >= left - 0.001 else n
            self.shots.append((s, n))
            left -= n
            i += 1
        self.k, self.p, self.left, self.last = 0, None, 0, None
        self.done = 0.0

    def _open(self):
        s, n = self.shots[self.k]
        sw, sh, _ = probe(s['clip'])
        z = float(s.get('zoom') or 1.0)
        scale = max(self.w / sw, self.h / sh) * z
        rw, rh = int(math.ceil(sw * scale / 2)) * 2, int(math.ceil(sh * scale / 2)) * 2
        upright = sh > sw
        fx, fy = s.get('focus') or (0.5, 0.36 if upright and not self.soft else 0.5)  # a face stands in the upper part of a phone film
        x, y = int(max(0, min(rw - self.w, rw * fx - self.w / 2))), int(max(0, min(rh - self.h, rh * fy - self.h / 2)))
        self.frames = max(1, int(round((self.done + n) * FPS)) - int(round(self.done * FPS)))
        self.done += n
        vf = f'fps={FPS},scale={rw}:{rh}:flags=lanczos,crop={self.w}:{self.h}:{x}:{y}'
        if upright and not self.soft and self.w > 1.4 * self.h:
            # Filling a wide screen, a phone film would show a chin and no eyes: it stands in the middle, four to five, its own blurred colour beside it.
            pw = int(self.h * 0.8 / 2) * 2
            ph = int(math.ceil(pw * sh / sw / 2)) * 2
            top = int(max(0, min(ph - self.h, ph * fy - self.h / 2)))
            vf = (f'fps={FPS},split[a][b];[a]scale=96:54:force_original_aspect_ratio=increase,crop=96:54,gblur=5,eq=brightness=-0.12,scale={self.w}:{self.h}:flags=bicubic[bg];'
                  f'[b]scale={pw}:{ph}:flags=lanczos,crop={pw}:{self.h}:0:{top}[fg];[bg][fg]overlay=(W-w)/2:0')
        if self.soft:  # down to a few points across: colour and movement stay, people do not
            vf += f',scale={12 if self.w > self.h else 8}:{8 if self.w > self.h else 14}:flags=area,scale={self.w}:{self.h}:flags=bicubic'
        self.p = subprocess.Popen(['ffmpeg', '-v', 'error', '-nostdin', '-ss', f"{s['start']:.3f}", '-t', f'{n + 0.4:.3f}', '-i', s['clip'], '-an',
                                   '-vf', vf, '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, bufsize=self.w * self.h * 3)
        self.left = self.frames

    def next(self):
        if self.left == 0:
            if self.p:
                self.p.stdout.close()
                self.p.kill()
                self.p.wait()
                self.k += 1
            if self.k >= len(self.shots):
                return self.last
            self._open()
        self.left -= 1
        raw = self.p.stdout.read(self.w * self.h * 3)
        if len(raw) == self.w * self.h * 3:
            self.last = np.frombuffer(raw, dtype=np.uint8).reshape(self.h, self.w, 3)
        return self.last

    def close(self):
        if self.p:
            self.p.stdout.close()
            self.p.kill()
            self.p.wait()


# ---------------------------------------------------------------- the graphics every scene shares

class Look:
    def __init__(self, L, plan):
        self.L, self.plan = L, plan
        self.bug, self.chip = self._bug(), self._chip()
        self._ticker()
        self.back = self._backdrop()

    def _bug(self):
        f = F('n9', 34 if not self.L.tall else 40)
        t = 'NEWS EDITION'
        w = int(tw(t, f)) + 44
        h = 60 if not self.L.tall else 70
        img, d = canvas(w, h)
        d.rectangle((0, 0, w, h), fill=RED + (255,))
        d.text((w / 2, h / 2), t, font=f, fill=WHITE, anchor='mm')
        return Sprite(img)

    def _chip(self):
        t = self.plan.get('topic') or ''
        if not t:
            return None
        f = F('h', 32 if not self.L.tall else 38)
        w, h = int(tw(t, f)) + 48, 60 if not self.L.tall else 70
        img, d = canvas(w, h)
        d.rectangle((0, 0, w, h), fill=NAVY + (235,))
        d.rectangle((w - 8, 0, w, h), fill=GOLD + (255,))
        d.text(((w - 8) / 2, h / 2), t, font=f, fill=WHITE, anchor='mm')
        return Sprite(img)

    def _ticker(self):
        L = self.L
        y, h = L.TICK
        f = F('h', 34 if not L.tall else 38)
        items = [' '.join(x.split()) for x in self.plan.get('ticker') or []]
        gap = 78
        unit = sum(int(tw(t, f)) + gap for t in items) or 1
        reps = L.W // unit + 2
        img, d = canvas(unit * reps, h, WHITE + (255,))
        x = 0
        for _ in range(reps):
            for t in items:
                d.text((x, h / 2), t, font=f, fill=INK, anchor='lm')
                x += int(tw(t, f))
                d.ellipse((x + gap / 2 - 6, h / 2 - 6, x + gap / 2 + 6, h / 2 + 6), fill=RED)
                x += gap
        self.strip, self.unit = np.asarray(img.convert('RGB')), unit
        lf = F('h', 36 if not L.tall else 40)
        lw = int(tw('ताज़ा', lf)) + 76
        img, d = canvas(lw, h, RED + (255,))
        d.text((lw / 2, h / 2), 'ताज़ा', font=lf, fill=WHITE, anchor='mm')
        self.label = np.asarray(img.convert('RGB'))

    def _backdrop(self):
        L = self.L
        yy = np.linspace(0, 1, L.H)[:, None, None]
        base = np.array(NAVY)[None, None, :] * (1 - yy) + np.array(DEEP)[None, None, :] * yy
        base = np.repeat(base, L.W, axis=1)
        X, Y = np.meshgrid(np.arange(L.W), np.arange(L.H))
        band = (((X + Y) % 460) < 130).astype(float)[:, :, None]
        return np.clip(base + band * 6, 0, 255).astype(np.uint8)

    def frame(self):
        return self.back.copy()

    def top(self, f, t=9.0, bar=True):
        """The name and the topic; on a tall screen they stand on their own strip above the picture."""
        L = self.L
        if L.tall:
            if bar:
                f[0:150] = NAVY
                f[146:150] = GOLD
            self.bug.lay(f, 40, 42)
            if self.chip:
                self.chip.lay(f, L.W - 40 - self.chip.w, 42)
        else:
            self.bug.lay(f, 48, 40)
            if self.chip:
                self.chip.lay(f, L.W - 48 - self.chip.w, 40)

    def ticker(self, f, clock):
        y, h = self.L.TICK
        x = int(clock * 120) % self.unit
        f[y:y + h] = self.strip[:, x:x + self.L.W]
        f[y:y + h, :self.label.shape[1]] = self.label
        f[y - 4:y] = GOLD if self.L.tall else RED

    def under(self, f):
        """The tall screen under the picture: a calm navy floor for the lower third, the captions and the ticker."""
        if self.L.tall:
            f[1290:] = self.back[1290:]
            f[1286:1290] = GOLD


class Third:
    """The lower third: a small red tag over a navy bar with a yellow edge, as in the owner's sample."""

    def __init__(self, L, tag, line):
        self.L = L
        tall = L.tall
        ft = F('h', 30 if not tall else 36)
        self.tag = None
        if tag:
            w, h = int(tw(tag, ft)) + 40, 46 if not tall else 54
            img, d = canvas(w, h)
            d.rectangle((0, 0, w, h), fill=RED + (255,))
            d.text((w / 2, h / 2), tag, font=ft, fill=WHITE, anchor='mm')
            self.tag = Sprite(img)
        w = L.W - 96 if not tall else L.W - 80
        h = L.LINE_H
        font, lines, lh = fit(line, (62, 58, 54, 50, 46) if not tall else (66, 62, 58, 54, 50, 46), w - 80, 1 if not tall else 2)
        if tall and len(lines) == 1:
            h = 112
        self.h = h
        img, d = canvas(w, h)
        for i in range(w):  # a light shade from left to right, so the bar does not read as a flat box
            k = i / w
            d.line((i, 0, i, h), fill=tuple(int(NAVY[c] * (1 - k) + PANEL[c] * k) for c in range(3)) + (245,))
        d.rectangle((0, 0, 11, h), fill=GOLD + (255,))
        y = (h - lh * len(lines)) / 2
        for k, ln in enumerate(lines):
            d.text((38, y + k * lh + lh / 2), ln, font=font, fill=WHITE, anchor='lm')
        self.bar = Sprite(img)

    def lay(self, f, t, left=9.0):
        L = self.L
        x = 48 if not L.tall else 40
        y = L.LINE_Y
        a = ease((t - 0.15) / 0.45) * (1.0 if left > 0.25 else max(0.0, left / 0.25))
        self.bar.lay(f, x, y, 1.0 if a > 0.98 else a, reveal=ease((t - 0.1) / 0.5))
        if self.tag:
            self.tag.lay(f, x, y - self.tag.h, 1.0, reveal=ease(t / 0.35))


_caps = {}


def caption(L, text, colour):
    key = (L.tall, text, colour)
    if key not in _caps:
        font, lines, lh = fit(text, (52, 48, 44, 40) if not L.tall else (56, 52, 48, 44), L.CAP_W, 2)
        w = int(max(tw(x, font) for x in lines)) + 56
        h = lh * len(lines) + 22
        img, d = canvas(w, h)
        d.rounded_rectangle((0, 0, w - 1, h - 1), 8, fill=(6, 8, 14, 225))
        for k, ln in enumerate(lines):
            d.text((w / 2, 11 + lh * k + lh / 2), ln, font=font, fill=colour, anchor='mm')
        _caps[key] = Sprite(img)
    return _caps[key]


def lay_caption(L, f, caps, t, colour):
    c = next((c for c in caps if c['start'] <= t < c['end']), None)
    if c:
        s = caption(L, c['text'], colour)
        s.lay(f, (L.W - s.w) / 2, L.CAP_Y - s.h / 2)


# ---------------------------------------------------------------- the scenes

GAP = 0.3  # before the narrator starts and after the line


class Scene:
    """One scene: .dur seconds, .frame(t, clock) the picture, .sound a list of (file, start in file, length, at, kind)."""
    third = None
    caps = ()
    cap_colour = WHITE

    def __init__(self, look, s):
        self.look, self.L, self.s = look, look.L, s
        self.sound = []
        self.voice = s.get('voice')
        if self.voice:
            n = seconds(self.voice)
            self.delay = float(s.get('delay', GAP))
            self.dur = self.delay + n + float(s.get('after', GAP))
            self.sound.append((self.voice, 0.0, n, self.delay, 'voice'))
            if s.get('text'):
                self.caps = phrases(s['text'], self.delay, self.delay + n, 30 if self.L.tall else 34)
        else:
            self.delay = 0.0
            self.dur = float(s.get('dur', 3))
        if s.get('line'):
            self.third = Third(self.L, s.get('tag'), s['line'])

    def pic_size(self):
        x0, y0, x1, y1 = self.L.PIC
        return x1 - x0, y1 - y0

    def start(self):
        pass

    def finish(self):
        film = getattr(self, 'film', None)
        if film:
            film.close()


class FilmScene(Scene):
    """Footage (or the anchor) full screen with the lower third; captions of the narrator only on the tall screen."""

    def shots(self):
        return self.s['shots']

    def start(self):
        self.film = Film(self.shots(), *self.pic_size(), self.dur)

    def frame(self, t, clock):
        L, look = self.L, self.look
        x0, y0, x1, y1 = L.PIC
        f = look.frame() if L.tall else np.empty((L.H, L.W, 3), np.uint8)
        f[y0:y1, x0:x1] = self.film.next()
        look.under(f)
        look.top(f)
        if self.third:
            self.third.lay(f, t)
        if L.tall or self.cap_colour != WHITE:
            lay_caption(L, f, self.caps, t, self.cap_colour)
        look.ticker(f, clock)
        return f


class Anchor(FilmScene):
    def __init__(self, look, s):
        super().__init__(look, s)
        a = float(s.get('start', 0))
        b = float(s.get('end') or probe(s['video'])[2])
        if not self.voice:  # the anchor's own sound
            self.dur = b - a
            self.sound.append((s['video'], a, b - a, 0.0, 'voice'))
            if s.get('text'):
                self.caps = phrases(s['text'], float(s.get('said', 0.1)), self.dur - 0.15, 30 if self.L.tall else 34)
        self._shot = [{'clip': s['video'], 'start': a, 'end': b, 'focus': s.get('focus') or [0.5, 0.5], 'zoom': s.get('zoom') or 1.0}]

    def shots(self):
        return self._shot


class Byte(FilmScene):
    cap_colour = GOLD

    def __init__(self, look, s):
        super().__init__(look, s)
        self.dur = s['end'] - s['start']
        self.sound.append((s['clip'], s['start'], self.dur, 0.0, 'byte'))
        most = 30 if self.L.tall else 38
        self.caps = [c for seg in s.get('captions') or [] for c in phrases(seg['text'], seg['start'], seg['end'], most)]

    def shots(self):
        s = self.s
        return [{'clip': s['clip'], 'start': s['start'], 'end': s['end'], 'focus': s.get('focus'), 'zoom': s.get('zoom')}]


class Title(Scene):
    """The story's name on a red band over its own pictures."""

    def __init__(self, look, s):
        super().__init__(look, s)
        L, p = self.L, look.plan
        font, lines, lh = fit(p['title'], (132, 120, 108, 96, 84, 76), L.W - 160, 1 if not L.tall else 3)
        h = lh * len(lines) + 60
        img, d = canvas(L.W, h, RED + (255,))
        d.rectangle((0, 0, L.W, 8), fill=GOLD + (255,))
        d.rectangle((0, h - 8, L.W, h), fill=GOLD + (255,))
        for k, ln in enumerate(lines):
            d.text((L.W / 2, 30 + lh * k + lh / 2), ln, font=font, fill=WHITE, anchor='mm')
        self.band = Sprite(img)
        fk = F('h', 56)
        img, d = canvas(tw(p.get('kicker', ''), fk) + 60, 84)
        d.text((img.width / 2, 42), p.get('kicker', ''), font=fk, fill=GOLD, anchor='mm')
        self.kick = Sprite(img)
        fd = F('h', 44)
        img, d = canvas(tw(p.get('date', ''), fd) + 60, 70)
        d.text((img.width / 2, 35), p.get('date', ''), font=fd, fill=WHITE, anchor='mm')
        self.date = Sprite(img)

    def start(self):
        soft = self.s.get('soft')
        self.film = Film(soft or self.s['shots'], self.L.W, self.L.H, self.dur, soft=bool(soft))

    def frame(self, t, clock):
        L = self.L
        f = (self.film.next().astype(np.uint16) * 105 // 255 + np.array((2, 8, 24), np.uint16)).astype(np.uint8)
        y = (L.H - self.band.h) / 2
        self.band.lay(f, 0, y, 1.0, reveal=ease(t / 0.45))
        a = ease((t - 0.3) / 0.35)
        self.kick.lay(f, (L.W - self.kick.w) / 2, y - self.kick.h - 16, a)
        self.date.lay(f, (L.W - self.date.w) / 2, y + self.band.h + 18, a)
        self.look.bug.lay(f, 48 if not L.tall else 40, 40 if not L.tall else 42)
        return f


class End(Scene):
    def __init__(self, look, s):
        super().__init__(look, s)
        L = self.L
        img, d = canvas(L.W, 250, RED + (255,))
        d.rectangle((0, 0, L.W, 8), fill=GOLD + (255,))
        d.rectangle((0, 242, L.W, 250), fill=GOLD + (255,))
        d.text((L.W / 2, 125), 'न्यूज़ एडिशन', font=F('h', 132), fill=WHITE, anchor='mm')
        self.band = Sprite(img)
        fk, fu = F('h', 54), F('n7', 46)
        img, d = canvas(L.W, 90)
        d.text((L.W / 2, 45), 'और ख़बरों के लिए देखते रहिए', font=fk, fill=GOLD, anchor='mm')
        self.a = Sprite(img)
        img, d = canvas(L.W, 80)
        d.text((L.W / 2, 40), 'newsedition.in', font=fu, fill=WHITE, anchor='mm')
        self.b = Sprite(img)

    def frame(self, t, clock):
        L, f = self.L, self.look.frame()
        y = (L.H - 250) / 2
        self.band.lay(f, 0, y, 1.0, reveal=ease(t / 0.4))
        a = ease((t - 0.2) / 0.3)
        self.a.lay(f, 0, y - 120, a)
        self.b.lay(f, 0, y + 280, a)
        return f


class Graphic(Scene):
    """A screen of facts: title on top, moving pictures beside (under, on a tall screen) what the narrator says."""
    picture = None  # (x0, y0, x1, y1)

    def head(self, maxw):
        L, s = self.L, self.s
        fk = F('h', 36 if not L.tall else 40)
        font, lines, lh = fit(s['title'], (66, 60, 54, 48) if not L.tall else (68, 62, 56, 50), maxw - 40, 2)
        h = 58 + lh * len(lines)
        img, d = canvas(maxw, h + 8)
        d.rectangle((0, 4, 12, h), fill=RED + (255,))
        d.text((38, 2), s.get('kicker', ''), font=fk, fill=GOLD)
        for k, ln in enumerate(lines):
            d.text((38, 54 + k * lh), ln, font=font, fill=WHITE)
        return Sprite(img)

    def start(self):
        if self.picture:
            x0, y0, x1, y1 = self.picture
            self.film = Film(self.s['shots'], x1 - x0, y1 - y0, self.dur)
        elif self.s.get('soft'):
            self.film = Film(self.s['soft'], self.L.W, self.L.H, self.dur, soft=True)

    def base(self):
        f = self.look.frame()
        if self.s.get('soft') and not self.picture:
            f = (self.film.next().astype(np.uint16) * 92 // 255 + f.astype(np.uint16) * 120 // 255).astype(np.uint8)
        if self.picture:
            x0, y0, x1, y1 = self.picture
            f[y0 - 6:y1 + 6, x0 - 6:x1 + 6] = WHITE
            f[y1 + 6:y1 + 14, x0 - 6:x1 + 6] = RED
            f[y0:y1, x0:x1] = self.film.next()
        return f

    def done(self, f, t, clock):
        self.look.top(f)
        if self.L.tall:
            lay_caption(self.L, f, self.caps, t, WHITE)
        self.look.ticker(f, clock)
        return f


class Board(Graphic):
    """Points, each coming in when the narrator reaches it; the first is there at once, so the screen is never empty."""

    def __init__(self, look, s):
        super().__init__(look, s)
        L = self.L
        if s.get('shots'):
            self.picture = (1180, 190, 1872, 900) if not L.tall else (40, 200, 1040, 700)
        self.hd = self.head((1060 if self.picture else 1780) if not L.tall else 1000)
        self.hx, self.hy = (60, 150) if not L.tall else (40, 750 if self.picture else 330)
        w = (1040 if self.picture else 1800) if not L.tall else 1000
        n = len(s['points'])
        y = self.hy + self.hd.h + 34
        room = ((940 if not L.tall else 1490) - y) // n
        h = min(150 if not L.tall else 136, room - 18)
        self.rows = []
        for k, p in enumerate(s['points']):
            img, d = canvas(w, h)
            d.rectangle((0, 0, w, h), fill=(240, 243, 250, 255))
            mark = str(p.get('mark') or '')
            fm = F('h', 50)
            mw = max(112, int(tw(mark, fm)) + 44) if mark else 112
            d.rectangle((0, 0, mw, h), fill=RED + (255,))
            if mark:
                d.text((mw / 2, h / 2), mark, font=fm, fill=WHITE, anchor='mm')
            else:
                cx, cy = mw / 2, h / 2
                d.line((cx - 22, cy + 2, cx - 6, cy + 18, cx + 24, cy - 18), fill=WHITE, width=10, joint='curve')
            font, lines, lh = fit(p['text'], (48, 44, 40, 36), w - mw - 60, 2)
            yy = (h - lh * len(lines)) / 2
            for j, ln in enumerate(lines):
                d.text((mw + 30, yy + j * lh + lh / 2), ln, font=font, fill=INK, anchor='lm')
            at = 0.0 if k == 0 else self.delay + float(p.get('at') or 0) - 0.25
            self.rows.append((Sprite(img), y + k * (h + 18), at))

    def frame(self, t, clock):
        f = self.base()
        self.hd.lay(f, self.hx, self.hy, 1.0)  # there from the first frame: no empty screen
        for sp, y, at in self.rows:
            k = (t - at) / 0.4
            if k > 0:
                sp.lay(f, self.hx - (1 - ease(k)) * 80, y, min(1.0, k * 2))
        return self.done(f, t, clock)


class Share(Graphic):
    """A whole as squares, the part lit in it, and the part of that part: 403 seats, 44 offered, 40 of them the rival's."""

    def __init__(self, look, s):
        super().__init__(look, s)
        L = self.L
        self.hd = self.head(1780 if not L.tall else 1000)
        self.hx, self.hy = (60, 130) if not L.tall else (40, 190)
        whole, part, inner = int(s['whole']), int(s['part']), int(s.get('inner') or 0)
        box = (70, 300, 1180, 950) if not L.tall else (50, 420, 1030, 1010)
        bw, bh = box[2] - box[0], box[3] - box[1]
        cols = max(1, int(round(math.sqrt(whole * bw / bh))))
        while math.ceil(whole / cols) * (bw / cols) > bh + 1:
            cols += 1
        cell = bw / cols
        g = max(2, cell * 0.16)
        self.cells = [(int(box[0] + (i % cols) * cell), int(box[1] + (i // cols) * cell), int(cell - g)) for i in range(whole)]
        # The part is a block of whole columns from the left, so 44 of 403 is read at a glance.
        rows = math.ceil(whole / cols)
        order = sorted(range(whole), key=lambda i: (i % cols, i // cols))
        self.lit = order[:part]
        self.inner = order[:inner]
        self.rows_n = rows
        self.at = {k: self.delay + float(v) for k, v in (s.get('at') or {}).items()}
        lab = s['labels']
        self.nums = []
        spots = [(1260, 330), (1260, 540), (1260, 750)] if not L.tall else [(50, 1050), (380, 1050), (710, 1050)]
        for (key, n, colour), (x, y) in zip([('whole', whole, SOFT), ('part', part, GOLD), ('inner', inner, (255, 92, 92))], spots):
            if n:
                self.nums.append((key, n, colour, lab[key], x, y))
        self.still = {}

    def number(self, key, n, colour, label, shown):
        k = (key, shown)
        if k not in self.still:
            L = self.L
            w, h = (600, 190) if not L.tall else (320, 250)
            img, d = canvas(w, h)
            d.rectangle((0, 8, 10, h - 12), fill=colour + (255,))
            fn = F('n9', 104 if not L.tall else 96)
            d.text((34, 52), str(shown), font=fn, fill=colour, anchor='lm')
            font, lines, lh = fit(label, (40, 36, 32, 28), w - 50, 2 if not L.tall else 3)
            for j, ln in enumerate(lines):
                d.text((34, 108 + j * lh), ln, font=font, fill=WHITE)
            self.still[k] = Sprite(img)
        return self.still[k]

    def frame(self, t, clock):
        L, f = self.L, self.look.frame()
        self.hd.lay(f, self.hx, self.hy, 1.0)  # there from the first frame: no empty screen
        whole = len(self.cells)
        grown = int(whole * ease(t / 0.9))
        colours = [(70, 96, 150)] * grown
        pt = self.at.get('part', 1.5)
        if t > pt:
            for j in self.lit[:int(math.ceil(len(self.lit) * ease((t - pt) / 1.0)))]:
                if j < grown:
                    colours[j] = GOLD
        it = self.at.get('inner', 1e9)
        if self.inner and t > it:
            for j in self.inner[:int(math.ceil(len(self.inner) * ease((t - it) / 1.0)))]:
                if j < grown:
                    colours[j] = (232, 48, 56)
        for (x, y, c), col in zip(self.cells, colours):
            f[y:y + c, x:x + c] = col
        for key, n, colour, label, x, y in self.nums:
            at = 0.0 if key == 'whole' else self.at.get(key, 1e9)
            k = (t - at) / 0.9
            if k > 0:
                self.number(key, n, colour, label, int(round(n * ease(k)))).lay(f, x, y, min(1.0, k * 3))
        return self.done(f, t, clock)


class Quote(Graphic):
    """A byte whose clip is only a small or upright picture: the speaker in a window, the name and the words in large type beside it
    (never a narrow picture between dark bars). The words come in as they are said."""

    def __init__(self, look, s):
        super().__init__(look, s)
        L = self.L
        self.dur = s['end'] - s['start']
        self.sound.append((s['clip'], s['start'], self.dur, 0.0, 'byte'))
        s['shots'] = [{'clip': s['clip'], 'start': s['start'], 'end': s['end'], 'focus': s.get('focus'), 'zoom': s.get('zoom')}]
        self.picture = (80, 170, 780, 870) if not L.tall else (190, 200, 890, 900)
        x, w = (850, 1000) if not L.tall else (40, 1000)
        y = 176 if not L.tall else 950
        ft, fn = F('h', 34 if not L.tall else 38), F('h', 64)
        img, d = canvas(w, 150)
        d.rectangle((0, 0, tw(s['tag'], ft) + 40, 50), fill=RED + (255,))
        d.text((20, 25), s['tag'], font=ft, fill=WHITE, anchor='lm')
        d.text((0, 104), s['line'], font=fn, fill=WHITE, anchor='lm')
        self.name, self.nx, self.ny = Sprite(img), x, y
        words = [(seg['text'], seg['start']) for seg in s['captions']]
        font, _, lh = fit(' '.join(t for t, _ in words), (64, 58, 52, 46, 40), w - 46, 8)
        y += 176
        self.rows = []
        for t, at in words:
            lines = wrap(t, font, w - 46)
            img, d = canvas(w, lh * len(lines))
            d.rectangle((0, 8, 8, lh * len(lines) - 4), fill=GOLD + (255,))
            for k, ln in enumerate(lines):
                d.text((36, lh * k + lh / 2), ln, font=font, fill=GOLD, anchor='lm')
            self.rows.append((Sprite(img), y, at))
            y += lh * len(lines) + 10

    def frame(self, t, clock):
        f = self.base()
        self.name.lay(f, self.nx, self.ny, 1.0, reveal=ease(t / 0.4))
        for sp, y, at in self.rows:
            k = (t - at) / 0.3
            if k > 0:
                sp.lay(f, self.nx, y, min(1.0, k))
        self.look.top(f)
        self.look.ticker(f, clock)
        return f


class Words(Graphic):
    """What the narrator says, sentence by sentence in large type, the figures in gold."""

    def __init__(self, look, s):
        super().__init__(look, s)
        L = self.L
        s['title'] = s['line']
        self.third = None
        self.hd = self.head(1780 if not L.tall else 1000)
        self.hx, self.hy = (60, 130) if not L.tall else (40, 230)
        w = 1760 if not L.tall else 1000
        n, text = seconds(self.voice), s['text']
        parts = [x.strip() for x in re.findall(r'[^।?!]+[।?!]?', text) if x.strip()]
        y = self.hy + self.hd.h + (50 if not L.tall else 70)
        room = (960 if not L.tall else 1560) - y - 26 * (len(parts) - 1)
        for size in (76, 70, 64, 58, 52, 46, 40):
            font, lh = F('h', size), int(size * 1.42)
            rows = [wrap(x, font, w - 60) for x in parts]
            if sum(len(r) for r in rows) * lh <= room:
                break
        else:
            raise SystemExit(f'text too long for its place: {text}')
        if not L.tall:
            y += max(0, (room - sum(len(r) for r in rows) * lh) // 3)
        self.rows, said = [], 0
        for x, lines in zip(parts, rows):
            img, d = canvas(w, lh * len(lines))
            d.rectangle((0, 10, 8, lh * len(lines) - 8), fill=RED + (255,))
            for k, ln in enumerate(lines):
                at = 44
                for word in ln.split():
                    d.text((at, lh * k + lh / 2), word, font=font, fill=GOLD if re.search(r'\d', word) else WHITE, anchor='lm')
                    at += tw(word + ' ', font)
            self.rows.append((Sprite(img), y, self.delay + n * said / max(1, len(text)) - 0.2 if said else -0.1))
            said += len(x)
            y += lh * len(lines) + 26
        self.caps = ()

    def frame(self, t, clock):
        f = self.base()
        self.hd.lay(f, self.hx, self.hy, 1.0)  # there from the first frame: no empty screen
        for sp, y, at in self.rows:
            k = (t - at) / 0.4
            if k > 0:
                sp.lay(f, self.hx, y, min(1.0, k * 2), reveal=ease(k))
        return self.done(f, t, clock)


KINDS = {'words': Words, 'quote': Quote, 'title': Title, 'anchor': Anchor, 'vo': FilmScene, 'byte': Byte, 'board': Board, 'share': Share, 'end': End}


# ---------------------------------------------------------------- sound

def pcm(path, start, length, norm):
    """A piece of sound as 48 kHz stereo at broadcast level, with soft edges."""
    af = f'afade=t=in:d=0.04,afade=t=out:st={max(0, length - 0.08):.3f}:d=0.08'
    if norm:
        af = 'loudnorm=I=-16:TP=-2:LRA=11,' + af
    raw = subprocess.check_output(['ffmpeg', '-v', 'error', '-nostdin', '-ss', f'{start:.3f}', '-t', f'{length:.3f}', '-i', path, '-vn', '-af', af, '-ac', '2', '-ar', str(SR), '-f', 'f32le', '-'])
    return np.frombuffer(raw, dtype=np.float32).reshape(-1, 2)


def whoosh(n=0.55):
    t = np.arange(int(SR * n)) / SR
    rng = np.random.default_rng(4)
    y = np.cumsum(rng.standard_normal(len(t)))
    y -= np.convolve(y, np.ones(400) / 400, 'same')
    y = y / (np.abs(y).max() + 1e-9) * np.sin(np.pi * t / n) ** 2 * 0.11
    return np.stack([y, y], 1).astype(np.float32)


def music(total, loud):
    """A calm news pulse made in code. loud: [(start, end)] where nobody speaks, a little louder there."""
    n = int(SR * total)
    t = np.arange(n) / SR
    y = np.zeros(n, np.float64)
    for k in range(int(total / 2) + 1):
        ch = [[45, 52, 57, 60], [41, 48, 53, 57], [43, 50, 55, 59], [45, 52, 57, 60]][(k // 2) % 4]
        i0 = k * 2 * SR
        m = min(2 * SR, n - i0)
        if m <= 0:
            break
        tt = t[:m]
        env = np.minimum(1, tt / 0.3) * np.minimum(1, (2.0 - tt) / 0.3)
        y[i0:i0 + m] += 0.09 * env * sum(np.sin(2 * np.pi * 440 * 2 ** ((x - 69) / 12) * tt) for x in ch[1:])
        for j in range(8):
            b0 = i0 + int(j * 0.25 * SR)
            bn = min(int(0.22 * SR), n - b0)
            if bn <= 0:
                break
            tb = t[:bn]
            y[b0:b0 + bn] += (0.30 if j % 4 == 0 else 0.14) * np.sin(2 * np.pi * 440 * 2 ** ((ch[0] - 69) / 12) * tb) * np.exp(-tb * 11)
    y /= np.abs(y).max() + 1e-9
    level = np.full(n, 0.035)
    for a, b in loud:
        level[int(a * SR):int(b * SR)] = 0.14
    w = int(0.35 * SR)
    c = np.cumsum(np.concatenate([np.full(w, level[0]), level]))
    level = (c[w:] - c[:-w]) / w
    fade = min(n, int(1.2 * SR))
    level[-fade:] *= np.linspace(1, 0, fade)
    y = (y * level).astype(np.float32)
    return np.stack([y, y], 1)


def mix(scenes, total, out):
    n = int(SR * total) + SR
    bus = np.zeros((n, 2), np.float32)
    at, talk, byte = 0.0, [], []
    for sc in scenes:
        for path, a, length, off, kind in sc.sound:
            x = pcm(path, a, length, True)
            i = int((at + off) * SR)
            bus[i:i + len(x)] += x
            (byte if kind == 'byte' else talk).append((at + off, at + off + length))
        if at > 0:
            w = whoosh()
            i = int(max(0, at - 0.25) * SR)
            bus[i:i + len(w)] += w * (0.5 if sc.s['type'] in ('byte', 'quote', 'anchor') else 1.0)
        at += sc.dur
    speech = sorted(talk + byte)
    loud, t = [], 0.0
    for a, b in speech:
        if a - t > 0.8:
            loud.append((t, a))
        t = max(t, b)
    if total - t > 0.8:
        loud.append((t, total))
    m = music(total, loud)
    for a, b in byte:  # a person's own words stand alone
        i0, i1 = int(a * SR), int(b * SR)
        m[i0:i1] *= 0.25
    bus[:len(m)] += m[:n]
    peak = np.abs(bus).max()
    if peak > 0.89:
        bus = np.tanh(bus / 0.89 * 0.92) * 0.89
    import wave
    with wave.open(out, 'wb') as w:
        w.setnchannels(2)
        w.setsampwidth(2)
        w.setframerate(SR)
        w.writeframes((np.clip(bus[:int(SR * total)], -1, 1) * 32767).astype(np.int16).tobytes())


# ---------------------------------------------------------------- putting it together

def render(plan, out, tall=False, only=None):
    L = Tall if tall else Wide
    look = Look(L, plan)
    scenes = [KINDS[s['type']](look, s) for s in plan['scenes'] if not (tall and s.get('wide_only')) and not (not tall and s.get('tall_only'))]
    # every scene a whole number of frames, so sound and picture never drift apart
    for sc in scenes:
        sc.n = int(round(sc.dur * FPS))
        sc.dur = sc.n / FPS
    total = sum(sc.dur for sc in scenes)
    base = os.path.splitext(out)[0]
    jobs, clock = [], 0.0
    for i, sc in enumerate(scenes):
        jobs.append((i, sc, clock))
        clock += sc.dur

    def one(job):
        i, sc, clock0 = job
        part = f'{base}-p{i:02d}.mp4'
        enc = subprocess.Popen(FF[:-1] + ['-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', f'{L.W}x{L.H}', '-r', str(FPS), '-i', '-', '-c:v', 'libx264', '-preset', 'veryfast',
                                '-crf', '19', '-maxrate', '4M', '-bufsize', '8M', '-pix_fmt', 'yuv420p', '-g', '50', '-video_track_timescale', '12800', part], stdin=subprocess.PIPE)
        sc.start()
        for k in range(sc.n):
            t = k / FPS
            enc.stdin.write(sc.frame(t, clock0 + t).tobytes())
        sc.finish()
        enc.stdin.close()
        if enc.wait():
            raise RuntimeError(f'scene {i} could not be written')
        return part

    picked = [j for j in jobs if only is None or j[0] in only]
    parts = _parallel(one, picked)
    if only is not None:
        return parts
    wav = f'{base}-mix.wav'
    mix(scenes, total, wav)
    lst = f'{base}-list.txt'
    with open(lst, 'w') as fh:
        fh.writelines(f"file '{os.path.abspath(p)}'\n" for p in parts)
    subprocess.check_call(FF + ['-f', 'concat', '-safe', '0', '-i', lst, '-i', wav, '-map', '0:v', '-map', '1:a', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '192k',
                                '-af', 'alimiter=limit=0.84:level=false', '-ar', str(SR), '-shortest', '-movflags', '+faststart', out])
    for p in parts + [wav, lst]:
        os.remove(p)
    marks, at = [], 0.0
    for sc in scenes:
        marks.append({'type': sc.s['type'], 'at': round(at, 2), 'seconds': sc.dur})
        at += sc.dur
    print(json.dumps({'out': out, 'seconds': round(total, 2), 'scenes': marks}, ensure_ascii=False))
    return marks


def _parallel(fn, jobs):
    """Scenes side by side in processes (each decodes, draws and encodes its own part)."""
    import multiprocessing as mp
    ctx = mp.get_context('fork')
    q = ctx.Queue()
    todo, running, got = list(jobs), {}, {}

    def work(job):
        try:
            q.put((job[0], fn(job), None))
        except BaseException as e:  # noqa: BLE001 (the message goes to the parent)
            q.put((job[0], None, repr(e)))
    most = max(1, min(4, os.cpu_count() or 2))
    while todo or running:
        while todo and len(running) < most:
            j = todo.pop(0)
            p = ctx.Process(target=work, args=(j,))
            p.start()
            running[j[0]] = p
        i, part, err = q.get()
        running.pop(i).join()
        if err:
            for p in running.values():
                p.terminate()
            raise SystemExit(f'scene {i}: {err}')
        got[i] = part
    return [got[j[0]] for j in jobs]


def check(plan):
    kinds = [s['type'] for s in plan['scenes']]
    bad = [k for k in kinds if k not in KINDS]
    if bad:
        raise SystemExit(f'unknown scene: {bad[0]}')
    if re.search(r'\bIANS\b|आईएएनएस|\bANI\b|\bPTI\b', json.dumps({k: v for k, v in plan.items() if k != 'scenes'}, ensure_ascii=False)
                 + ' '.join(str(s.get(k, '')) for s in plan['scenes'] for k in ('tag', 'line', 'text', 'title', 'kicker'))):
        raise SystemExit('an agency name is in the words of this package')


def main():
    args = [a for a in sys.argv[1:] if not a.startswith('--')]
    if len(args) != 2:
        raise SystemExit(__doc__)
    with open(args[0], encoding='utf-8') as fh:
        plan = json.load(fh)
    check(plan)
    render(plan, args[1], tall='--tall' in sys.argv)


if __name__ == '__main__':
    main()
