#!/usr/bin/env python3
"""The daily UP bulletin as one long 16:9 TV-style video (v2, 1 Jan 2027, after the owner found the first one unprofessional:
"Bhut hi bakwaas banaya hai bulletin ... poora unprofessional lag rha hai"). Made by ians/bulletin.mjs.

  ians_bulletin.py plan.json out.mp4      writes out.mp4 (1920x1080, 30 fps) and out.json {seconds, stories, chapters, parts}

plan.json:
  {"day": "YYYY-MM-DD", "outro": "...", "music": "bed.wav" (optional),
   "intro_voice": "a.mp3", "intro_text": "...",
   "rundown": [{"story": 0, "voice": "h0.mp3", "text": "..."}, ...]      the headlines read at the start (3 or 4)
   "stories": [{"file": "c.mp4", "headline": "...", "speaker": "...", "post": "...", "place": "...", "quote": "...",
                "voice": "s0.mp3", "script": "..."}]}
An upright (9:16) clip plays in a framed window on the right of a studio backdrop, with the story's place, headline and
speaker (or, during the byte, the speaker's name, post and words) on the left.

Running order, like a TV bulletin:
  1. opening titles (6 s): the show's name, the date and the NewsEdition wordmark with a band sliding across, music sting;
  2. the narrator's welcome over a title card, then the headlines rundown: each headline read over that story's own pictures;
  3. every story: a numbered story card (2.6 s), the narrator's script over the clip's own pictures (several cuts, the clip's
     sound low, the headline in a strap), then the speaker's byte trimmed at a pause (8 to 25 s) with a lower third giving
     the speaker's name and post (a story with no speaker gets 7 s of the place's own sound instead);
  4. a closing card with the question and "सब्सक्राइब करें", over music only (no clip sound, so no line plays twice).
Every part's sound is brought to the same loudness (-16 LUFS), so nothing jumps. A story with no narration is left out:
there is never a stretch with nobody explaining it. No agency credit, no flag colours, no logos of others on screen.
The parts are encoded alike and joined without a second encode. A chapter starts at each story card.
"""
import json
import math
import os
import re
import subprocess
import sys

from PIL import Image, ImageDraw

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, '..', 'package'))
from render4 import F, tw, RED, GOLD, NAVY, NAVY2, WHITE  # noqa: E402
import upmap  # noqa: E402
import studio  # noqa: E402

W, H = 1920, 1080
FPS = 30
MONTHS = ['जनवरी', 'फ़रवरी', 'मार्च', 'अप्रैल', 'मई', 'जून', 'जुलाई', 'अगस्त', 'सितंबर', 'अक्टूबर', 'नवंबर', 'दिसंबर']
BYTE_MIN, BYTE_MAX = 8.0, 25.0
LOUD = 'loudnorm=I=-16:TP=-1.5:LRA=11'
# Sound levels (owner 1 Jan 2027: the music was too loud, and leaders' voices were heard under the narrator).
# The narrator and a byte are each brought to -16 LUFS on their own; the music bed is set from its own measured
# loudness, 20 LU under a voice and at -27 LUFS where it plays alone; the mix is only peak-limited, never levelled again,
# so the music cannot come up to the voice's level.
FG_NORM = 'loudnorm=I=-16:TP=-2:LRA=11,aresample=48000'
MUSIC_UNDER = -36.0
MUSIC_ALONE = -27.0
LIMIT = 'alimiter=limit=0.84:level=false,aresample=48000'
_LOUDNESS = {}


def loudness(path):
    """Integrated loudness (LUFS) of a sound file, measured once."""
    if path not in _LOUDNESS:
        r = subprocess.run(['ffmpeg', '-v', 'info', '-i', path, '-vn', '-af', 'ebur128', '-f', 'null', '-'],
                           capture_output=True, text=True)
        m = re.findall(r'I:\s+(-?[0-9.]+) LUFS', r.stderr)
        _LOUDNESS[path] = float(m[-1]) if m else -20.0
    return _LOUDNESS[path]


def music_gain(music, target):
    """dB to bring the music bed to target LUFS."""
    return max(-40.0, min(20.0, target - loudness(music)))
ENC = ['-c:v', 'libx264', '-preset', os.environ.get('BULLETIN_PRESET', 'veryfast'), '-crf', '21', '-maxrate', '6000k',
       '-bufsize', '12000k', '-r', str(FPS), '-pix_fmt', 'yuv420p', '-g', '60',
       '-c:a', 'aac', '-b:a', '160k', '-ar', '48000', '-ac', '2']


# ---------------------------------------------------------------- probing

def probe(path):
    out = subprocess.check_output(['ffprobe', '-v', 'error', '-show_entries', 'stream=codec_type,width,height:format=duration',
                                   '-of', 'json', path])
    j = json.loads(out)
    v = next((s for s in j.get('streams', []) if s.get('codec_type') == 'video'), {})
    a = any(s.get('codec_type') == 'audio' for s in j.get('streams', []))
    return int(v.get('width') or 0), int(v.get('height') or 0), float(j.get('format', {}).get('duration') or 0), a


def seconds(path):
    return probe(path)[2]


def silences(path, noise='-32dB', d=0.35):
    """[(start, end)] of the pauses in a clip's sound."""
    p = subprocess.run(['ffmpeg', '-hide_banner', '-nostats', '-i', path, '-vn', '-af', f'silencedetect=noise={noise}:d={d}', '-f', 'null', '-'],
                       capture_output=True, text=True)
    out, cur = [], None
    for line in p.stderr.splitlines():
        m = re.search(r'silence_start: (-?[\d.]+)', line)
        if m:
            cur = max(0.0, float(m.group(1)))
        m = re.search(r'silence_end: ([\d.]+)', line)
        if m and cur is not None:
            out.append((cur, float(m.group(1))))
            cur = None
    if cur is not None:
        out.append((cur, 1e9))
    return out


def pick_byte(path, dur, least=BYTE_MIN, most=BYTE_MAX, gaps=None):
    """The speaker's byte: from the first speech to a pause between least and most seconds later (else cut at most)."""
    gaps = silences(path) if gaps is None else gaps
    start = 0.0
    if gaps and gaps[0][0] <= 0.2:
        start = min(gaps[0][1], max(0.0, dur - least))
    start = max(0.0, start - 0.15)
    ends = [g[0] for g in gaps if least <= g[0] - start <= most]
    end = (max(ends) + 0.25) if ends else min(dur, start + most)
    return round(start, 2), round(min(end, dur), 2)


def pick_cuts(dur, need, avoid=None, each=5.5):
    """Picture cuts for the narration: about `each` seconds each from different parts of the clip, outside the byte if it can."""
    n = max(1, round(need / each))
    length = need / n
    usable = [(0.0, dur)]
    if avoid and dur - (avoid[1] - avoid[0]) >= length * 2:
        usable = [(a, b) for a, b in [(0.0, avoid[0]), (avoid[1], dur)] if b - a >= length] or [(0.0, dur)]
    spots = []
    for a, b in usable:
        k = max(1, int((b - a) // length))
        spots += [a + i * (b - a - length) / (k - 1) for i in range(k)] if k > 1 else [a]
    spots = sorted(set(round(max(0.0, s), 2) for s in spots)) or [0.0]
    step = max(1, len(spots) // n)
    return [(spots[(i * step) % len(spots)], max(0.5, min(length, dur - spots[(i * step) % len(spots)]))) for i in range(n)]


def hindi_date(day):
    try:
        _, m, d = (int(x) for x in day.split('-'))
        return f'{d} {MONTHS[m - 1]}'
    except (ValueError, IndexError):
        return ''


# ---------------------------------------------------------------- graphics

def lines_for(text, font, maxw, most):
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
    return out if len(out) <= most else None


def fit(text, sizes, maxw, most, kind='h'):
    text = ' '.join((text or '').split())
    for size in sizes:
        font = F(kind, size)
        got = lines_for(text, font, maxw, most)
        if got:
            return font, got, int(size * 1.32)
    font = F(kind, sizes[-1])
    got = (lines_for(text, font, maxw, 99) or [text])[:most]
    got[-1] = got[-1].rstrip('.,') + '…'
    return font, got, int(sizes[-1] * 1.32)


def wordmark(d, x, y, size):
    fm = F('n9', size)
    d.text((x, y), 'News', font=fm, fill=RED)
    d.text((x + tw('News', fm), y), 'Edition', font=fm, fill=WHITE)


def bug(d, label, right=True):
    """The corner marks on every news picture: wordmark top left, the show and date top right (under the wordmark when the
    right side holds an upright clip's window)."""
    d.rounded_rectangle((44, 40, 404, 108), 10, fill=(8, 16, 34, 210))
    wordmark(d, 66, 50, 42)
    fl = F('h', 34)
    if not right:
        d.rounded_rectangle((44, 120, 44 + tw(label, fl) + 48, 176), 10, fill=(205, 18, 38, 225))
        d.text((68, 148), label, font=fl, fill=WHITE, anchor='lm')
        return
    lw = tw(label, fl) + 48
    d.rounded_rectangle((W - 44 - lw, 40, W - 44, 108), 10, fill=(205, 18, 38, 225))
    d.text((W - 44 - lw / 2, 74), label, font=fl, fill=WHITE, anchor='mm')


def strap_png(png, label, headline):
    """During the narration: the story's headline in one clean strap at the bottom."""
    img = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    bug(d, label)
    font, got, lh = fit(headline, (52, 48, 44, 40), W - 300, 1)
    top = H - 170
    d.rectangle((90, top, W - 90, top + 96), fill=(8, 16, 34, 232))
    d.rectangle((90, top, 104, top + 96), fill=RED + (255,))
    d.text((134, top + 48), got[0], font=font, fill=WHITE, anchor='lm')
    img.save(png)


def name_png(png, label, name, post):
    """During the byte: who is speaking, name in white on navy, post under it on red."""
    img = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    bug(d, label)
    fn = F('h', 54)
    fp = F('h', 36)
    name = ' '.join((name or '').split())[:60]
    post = ' '.join((post or '').split())[:80]
    width = min(max(tw(name, fn), tw(post, fp) if post else 0) + 120, W - 180)
    top = H - 230 if post else H - 180
    d.rectangle((90, top, 90 + width, top + 92), fill=(8, 16, 34, 238))
    d.rectangle((90, top, 104, top + 92 + (64 if post else 0)), fill=RED + (255,))
    d.text((134, top + 46), name, font=fn, fill=WHITE, anchor='lm')
    if post:
        d.rectangle((104, top + 92, 90 + width, top + 156), fill=(205, 18, 38, 235))
        d.text((134, top + 124), post, font=fp, fill=WHITE, anchor='lm')
    img.save(png)


def bug_png(png, label):
    """Only the corner marks, for natural sound with no speaker."""
    img = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    bug(ImageDraw.Draw(img), label)
    img.save(png)


# Upright (9:16) clips are not stretched over a blurred copy of themselves: they sit in a framed window on the right of a
# studio backdrop, and the left of the screen carries the story's text, as TV channels show phone videos.
CW, CH = 536, 952
CX, CY = W - 60 - CW, 30


def upright(w, h):
    return bool(w and h and w / h < 1.3)


def stage_png(png, label, kicker, big, sub='', quote=''):
    """The backdrop for an upright clip: corner marks, a frame where the clip goes, and the story's text on the left."""
    img = backdrop()
    d = ImageDraw.Draw(img)
    bug(d, label, right=False)
    d.rectangle((CX - 10, CY - 10, CX + CW + 10, CY + CH + 10), fill=(255, 255, 255, 255))
    d.rectangle((CX - 10, CY + CH + 10, CX + CW + 10, CY + CH + 18), fill=RED + (255,))
    x, maxw = 100, CX - 190
    y = 300
    if kicker:
        fk = F('h', 38)
        kw = min(tw(kicker, fk) + 44, maxw)
        d.rectangle((x, y, x + kw, y + 62), fill=RED + (255,))
        d.text((x + 22, y + 31), kicker, font=fk, fill=WHITE, anchor='lm')
        y += 100
    font, got, lh = fit(big, (78, 70, 62, 56, 50), maxw, 4)
    for k, ln in enumerate(got):
        d.text((x, y + k * lh), ln, font=font, fill=GOLD if k == 0 else WHITE)
    y += lh * len(got) + 30
    d.rectangle((x, y, x + 260, y + 10), fill=GOLD + (255,))
    y += 50
    if quote:
        fq, gq, lq = fit(f'“{quote}”', (48, 44, 40), maxw, 4)
        for k, ln in enumerate(gq):
            d.text((x, y + k * lq), ln, font=fq, fill=WHITE)
        y += lq * len(gq) + 30
    if sub:
        fs, gs, ls = fit(sub, (40, 36, 32), maxw, 2)
        for k, ln in enumerate(gs):
            d.text((x, y + k * ls), ln, font=fs, fill=(200, 210, 230))
    img.save(png)


# ---------------------------------------------------------------- the studio (v4, 1 Jan 2027)
# After the third sample looked like slides (a small window on an empty navy screen): every story is now a full TV screen.
# Left, the headline and the place; under them a 3D map of Uttar Pradesh turning slowly with the district pinned (upmap.py),
# and a card whose key points change as the narrator says them (during the byte: the speaker's words, name and post).
# Right, the clip in a tall frame. At the bottom, a ticker with all of the night's headlines runs all through.
CARD = (7, 13, 30)                           # the key points card, solid so a new point covers the last
TK_Y, TK_H, TK_L = H - 72, 72, 300          # ticker: top, height, width of its label box
MAP_BOX = (20, 340, 650, 990)                # map panel (x0, y0, x1, y1) beside an upright clip
KEY_BOX = (670, 360, 1270, 960)              # key points card
BRIEF_MAP = (760, 190, 1900, 1000)           # map panel of a story with no clip (graphics story)
BRIEF_KEY = (60, 360, 740, 960)
WEL_MAP = (640, 120, 1900, 1000)             # map panel of the welcome


def ticker_strip(png, headlines):
    """The ticker's moving text: all of the night's headlines, one after another with a red mark between them, repeated so
    it loops without a gap. Returns the width of one round."""
    f = F('h', 38)
    items = [' '.join(h.split()) for h in headlines if h]
    gap = 70
    unit = max(1, int(sum(tw(t, f) + gap for t in items)))
    reps = max(2, (W - TK_L) // unit + 2)
    img = Image.new('RGBA', (unit * reps, TK_H), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    x = 0
    for _ in range(reps):
        for t in items:
            d.text((x, TK_H / 2), t, font=f, fill=(12, 22, 48), anchor='lm')
            x += tw(t, f)
            d.rectangle((x + gap / 2 - 7, TK_H / 2 - 7, x + gap / 2 + 7, TK_H / 2 + 7), fill=RED + (255,))
            x += gap
    img.save(png)
    return unit


def ticker_base(d):
    d.rectangle((0, TK_Y, W, H), fill=(255, 255, 255, 255))
    d.rectangle((0, TK_Y, TK_L, H), fill=RED + (255,))
    d.text((TK_L / 2, TK_Y + TK_H / 2), 'UP बुलेटिन', font=F('h', 38), fill=WHITE, anchor='mm')
    d.rectangle((0, TK_Y - 6, W, TK_Y), fill=GOLD + (255,))


def mark(d, day):
    d.rounded_rectangle((44, 30, 404, 94), 10, fill=(8, 16, 34, 220))
    wordmark(d, 66, 38, 42)
    fl = F('h', 30)
    t = hindi_date(day)
    if t:
        d.rounded_rectangle((418, 30, 418 + tw(t, fl) + 40, 94), 10, fill=(205, 18, 38, 230))
        d.text((438, 62), t, font=fl, fill=WHITE, anchor='lm')


def card_frame(d, box):
    x0, y0, x1, y1 = box
    d.rectangle(box, fill=CARD + (255,))
    d.rectangle((x0, y0, x0 + 10, y1), fill=RED + (255,))
    d.rectangle((x0, y0, x1, y0 + 4), fill=(255, 255, 255, 60))


def studio_base(png, day, place, headline, layout='clip'):
    """The still layer of a story screen: backdrop, marks, place and headline, the card, the clip's frame and the ticker bar."""
    img = backdrop()
    d = ImageDraw.Draw(img)
    mark(d, day)
    x = 60
    maxw = (CX - 110) if layout == 'clip' else (W - 120)
    y = 122
    if place:
        fk = F('h', 34)
        d.rectangle((x, y, x + min(tw(place, fk) + 40, maxw), y + 54), fill=RED + (255,))
        d.text((x + 20, y + 27), place, font=fk, fill=WHITE, anchor='lm')
    y = 196
    font, got, lh = fit(headline, (62, 56, 50, 46), maxw, 2)
    for k, ln in enumerate(got):
        d.text((x, y + k * lh), ln, font=font, fill=GOLD if k == 0 else WHITE)
    card_frame(d, KEY_BOX if layout == 'clip' else BRIEF_KEY)
    if layout == 'clip':
        d.rectangle((CX - 8, CY - 8, CX + CW + 8, CY + CH + 8), fill=(255, 255, 255, 255))
        d.rectangle((CX - 8, CY + CH + 8, CX + CW + 8, CY + CH + 16), fill=RED + (255,))
    ticker_base(d)
    img.save(png)


def key_png(png, box, label, text, foot=''):
    """What the card says at one moment: a small gold label, the point in large type, and a footer line (who said it)."""
    x0, y0, x1, y1 = box
    w, h = x1 - x0, y1 - y0
    img = Image.new('RGBA', (w, h), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    d.rectangle((10, 4, w, h), fill=CARD + (255,))
    d.text((44, 40), label, font=F('h', 32), fill=GOLD)
    d.rectangle((44, 92, 164, 98), fill=GOLD + (255,))
    maxw = w - 80
    font, got, lh = fit(text, (58, 52, 48, 44, 40, 36), maxw, 6 if not foot else 5)
    y = 128
    for ln in got:
        d.text((44, y), ln, font=font, fill=WHITE)
        y += lh
    if foot:
        ff, gf, lf = fit(foot, (34, 30, 28), maxw, 2)
        fy = h - 40 - lf * len(gf)
        d.rectangle((44, fy - 22, w - 36, fy - 20), fill=(255, 255, 255, 70))
        for k, ln in enumerate(gf):
            d.text((44, fy + k * lf), ln, font=ff, fill=(205, 215, 235))
    img.save(png)


def welcome_base(png, day):
    img, d = solid()
    mark(d, day)
    d.text((90, 330), 'UP बुलेटिन', font=F('h', 118), fill=WHITE)
    d.text((94, 500), hindi_date(day), font=F('h', 56), fill=GOLD)
    d.rectangle((94, 600, 380, 612), fill=RED + (255,))
    d.text((94, 650), 'उत्तर प्रदेश की बड़ी खबरें', font=F('h', 46), fill=(210, 220, 240))
    ticker_base(d)
    img.save(png)


def key_times(n, start, dur):
    """n equal spans for the key points between start and start+dur."""
    n = max(1, n)
    step = dur / n
    return [(start + i * step, step) for i in range(n)]


def backdrop():
    """A plain studio-like backdrop: navy gradient with soft diagonal light bands (no flag colours)."""
    img = Image.new('RGBA', (W, H), (0, 0, 0, 255))
    d = ImageDraw.Draw(img)
    for y in range(H):
        t = y / H
        c = tuple(int(NAVY[i] * (1 - t) + NAVY2[i] * t) for i in range(3))
        d.line((0, y, W, y), fill=c + (255,))
    bands = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    b = ImageDraw.Draw(bands)
    for k in range(6):
        x0 = -400 + k * 420
        b.polygon([(x0, H), (x0 + 220, H), (x0 + 900, 0), (x0 + 680, 0)], fill=(255, 255, 255, 9))
    return Image.alpha_composite(img, bands)


def solid():
    img = backdrop()
    return img, ImageDraw.Draw(img)


def title_png(png, day):
    img, d = solid()
    wordmark(d, W / 2 - tw('NewsEdition', F('n9', 76)) / 2, 250, 76)
    d.text((W / 2, 520), 'UP बुलेटिन', font=F('h', 150), fill=WHITE, anchor='mm')
    d.text((W / 2, 660), f'{hindi_date(day)}  |  उत्तर प्रदेश की बड़ी खबरें', font=F('h', 50), fill=GOLD, anchor='mm')
    img.save(png)


def band_png(png):
    """The red band that slides across the opening titles."""
    Image.new('RGBA', (W, 18), RED + (255,)).save(png)


def welcome_png(png, day, text):
    img, d = solid()
    wordmark(d, 90, 70, 52)
    d.text((90, 250), 'UP बुलेटिन', font=F('h', 96), fill=WHITE)
    d.text((90, 390), hindi_date(day), font=F('h', 52), fill=GOLD)
    d.rectangle((90, 480, 330, 492), fill=RED + (255,))
    font, got, lh = fit(text, (54, 50, 46), W - 400, 5)
    for i, ln in enumerate(got):
        d.text((90, 560 + i * lh), ln, font=font, fill=WHITE)
    img.save(png)


def rundown_png(png, label, i, n, headline):
    img = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    bug(d, label)
    top = H - 300
    d.rectangle((90, top, 520, top + 64), fill=RED + (255,))
    d.text((120, top + 32), 'आज की बड़ी खबरें', font=F('h', 38), fill=WHITE, anchor='lm')
    d.text((500, top + 32), f'{i + 1}/{n}', font=F('n9', 34), fill=WHITE, anchor='rm')
    font, got, lh = fit(headline, (64, 58, 52, 46), W - 280, 2)
    box_h = 40 + lh * len(got)
    d.rectangle((90, top + 64, W - 90, top + 64 + box_h), fill=(8, 16, 34, 236))
    for k, ln in enumerate(got):
        d.text((124, top + 84 + k * lh), ln, font=font, fill=GOLD if k == 0 else WHITE)
    img.save(png)


def story_card_png(png, day, i, headline):
    img, d = solid()
    wordmark(d, 90, 70, 46)
    d.text((W - 90, 88), f'UP बुलेटिन  {hindi_date(day)}', font=F('h', 36), fill=GOLD, anchor='rm')
    d.text((150, 470), f'{i + 1:02d}', font=F('n9', 220), fill=RED, anchor='lm')
    font, got, lh = fit(headline, (84, 76, 68, 60), W - 760, 3)
    y = 470 - (lh * len(got)) / 2
    for k, ln in enumerate(got):
        d.text((560, y + k * lh), ln, font=font, fill=WHITE)
    d.rectangle((560, y + lh * len(got) + 30, 900, y + lh * len(got) + 42), fill=GOLD + (255,))
    img.save(png)


def closing_png(png, day, question):
    img, d = solid()
    wordmark(d, W / 2 - tw('NewsEdition', F('n9', 64)) / 2, 160, 64)
    font, got, lh = fit(question, (76, 68, 60), W - 360, 2)
    y = 420
    for k, ln in enumerate(got):
        d.text((W / 2, y + k * lh), ln, font=font, fill=GOLD, anchor='mm')
    d.text((W / 2, y + lh * len(got) + 60), 'कमेंट में अपनी राय लिखिए', font=F('h', 48), fill=WHITE, anchor='mm')
    d.rounded_rectangle((W / 2 - 520, 820, W / 2 + 520, 920), 14, fill=RED + (255,))
    d.text((W / 2, 870), 'हर रात UP बुलेटिन: सब्सक्राइब करें News Edition', font=F('h', 44), fill=WHITE, anchor='mm')
    img.save(png)


# ---------------------------------------------------------------- audio and picture helpers

def make_whoosh(path):
    """A short soft whoosh for the story cards, made from filtered noise (original, no sample library)."""
    if not os.path.exists(path):
        run(['-f', 'lavfi', '-i', 'anoisesrc=d=0.9:c=pink:a=0.6',
             '-af', 'highpass=f=300,lowpass=f=5000,afade=t=in:d=0.35,afade=t=out:st=0.4:d=0.5,volume=0.5',
             '-ar', '48000', '-ac', '2', path])
    return path


def music_input(music, dur):
    """ffmpeg input args for the music bed looped to dur (or silence)."""
    if music and os.path.exists(music):
        return ['-stream_loop', '-1', '-t', f'{dur:.2f}', '-i', music]
    return ['-f', 'lavfi', '-t', f'{dur:.2f}', '-i', 'anullsrc=r=48000:cl=stereo']


def picture_chain(idx, w, h):
    """Fills 1920x1080 with a wide clip (cropped to 16:9 if it is a little narrower)."""
    return f'[{idx}:v]scale=1920:1080:force_original_aspect_ratio=increase,crop=1920:1080,setsar=1'


def window_chain(idx):
    """An upright clip scaled into the window of the stage."""
    return f'[{idx}:v]scale={CW}:{CH}:force_original_aspect_ratio=decrease,pad={CW}:{CH}:(ow-iw)/2:(oh-ih)/2:color=black,setsar=1'


def run(cmd):
    subprocess.check_call(['ffmpeg', '-y', '-v', 'error'] + cmd)


# ---------------------------------------------------------------- parts

def part_card(png, dur, out, music=None, whoosh=None, band=None, fade=0.3, fade_out=True, fade_in=True):
    """A designed card held for dur seconds, music low (and a whoosh), fading in and out."""
    cmd = ['-loop', '1', '-t', f'{dur:.2f}', '-i', png] + music_input(music, dur)
    k = 2
    if band:
        cmd += ['-loop', '1', '-t', f'{dur:.2f}', '-i', band]
        vf = "[0:v]scale=1920:1080,setsar=1[bg];[bg][2:v]overlay=x='min(0,-W+t*W*1.6)':y=720"
        k = 3
    else:
        vf = '[0:v]scale=1920:1080,setsar=1'
    vf += f',fps={FPS},format=yuv420p'
    if fade:
        vf += (f',fade=t=in:d={fade}' if fade_in else '') + (f',fade=t=out:st={max(0, dur - fade):.2f}:d={fade}' if fade_out else '')
    vf += '[v]'
    af = f'[1:a]aresample=48000,aformat=channel_layouts=stereo,volume=0.5,afade=t=in:d=0.4,afade=t=out:st={max(0, dur - 0.6):.2f}:d=0.6[m]'
    last = '[m]'
    if whoosh:
        cmd += ['-i', whoosh]
        af += f';[{k}:a]aresample=48000,aformat=channel_layouts=stereo[w];[m][w]amix=inputs=2:duration=first:normalize=0[mm]'
        last = '[mm]'
    af += f';{last}{LOUD}[a]'
    run(cmd + ['-filter_complex', vf + ';' + af, '-map', '[v]', '-map', '[a]', '-t', f'{dur:.2f}'] + ENC + [out])
    return out


def part_voice_over_card(png, voice, out, music=None):
    """The welcome: the narrator over a designed card, music low under her."""
    dur = seconds(voice) + 1.2
    cmd = ['-loop', '1', '-t', f'{dur:.2f}', '-i', png] + music_input(music, dur) + ['-i', voice]
    vf = f'[0:v]scale=1920:1080,setsar=1,fps={FPS},format=yuv420p,fade=t=in:d=0.3[v]'
    af = ('[1:a]aresample=48000,aformat=channel_layouts=stereo,volume=0.18[m];'
          '[2:a]aresample=48000,aformat=channel_layouts=stereo,adelay=500|500[n];'
          f'[m][n]amix=inputs=2:duration=first:normalize=0,{LOUD}[a]')
    run(cmd + ['-filter_complex', vf + ';' + af, '-map', '[v]', '-map', '[a]', '-t', f'{dur:.2f}'] + ENC + [out])
    return out


def part_pictures(clip, cuts, png, voice, out, clip_level=0.0):
    """The narrator over the clip's own pictures: cuts joined, the clip's sound low under her. png is the strap overlay for a
    wide clip, or the stage (backdrop and text) for an upright one."""
    w, h, _, has_a = probe(clip)
    up = upright(w, h)
    dur = seconds(voice) + 0.9
    total = sum(c[1] for c in cuts)
    if total < dur:  # the last cut runs on so the pictures cover the voice
        s, l = cuts[-1]
        cuts = cuts[:-1] + [(s, l + dur - total)]
    cmd = []
    for s, l in cuts:
        cmd += ['-ss', f'{s:.2f}', '-t', f'{l:.2f}', '-i', clip]
    n = len(cuts)
    cmd += ['-loop', '1', '-t', f'{dur:.2f}', '-i', png, '-i', voice]
    vchains, achains = [], []
    for i in range(n):
        vchains.append((window_chain(i) if up else picture_chain(i, w, h)) + f',fps={FPS},format=yuv420p,setpts=PTS-STARTPTS[v{i}]')
        if has_a:
            achains.append(f'[{i}:a]aresample=48000,aformat=channel_layouts=stereo,asetpts=PTS-STARTPTS[a{i}]')
        else:
            achains.append(f'anullsrc=r=48000:cl=stereo,atrim=0:{cuts[i][1]:.2f}[a{i}]')
    joined = ''.join(f'[v{i}][a{i}]' for i in range(n)) + f'concat=n={n}:v=1:a=1[vc][ac]'
    if up:
        place = f';[{n}:v]scale=1920:1080,fps={FPS},format=yuv420p[st];[st][vc]overlay={CX}:{CY}:shortest=0,trim=0:{dur:.2f},setpts=PTS-STARTPTS[v]'
    else:
        place = f';[vc][{n}:v]overlay=0:0,trim=0:{dur:.2f},setpts=PTS-STARTPTS[v]'
    fc = ';'.join(vchains + achains) + ';' + joined + place
    fc += (f';[ac]volume={clip_level},apad,atrim=0:{dur:.2f},asetpts=PTS-STARTPTS[bed];'
           f'[{n + 1}:a]aresample=48000,aformat=channel_layouts=stereo,adelay=350|350[n];'
           f'[bed][n]amix=inputs=2:duration=first:normalize=0,{LOUD}[a]')
    run(cmd + ['-filter_complex', fc, '-map', '[v]', '-map', '[a]', '-t', f'{dur:.2f}'] + ENC + [out])
    return out


def part_byte(clip, start, end, png, out, bug_png_path=None):
    """The speaker's own words, trimmed at a pause. Wide clip: png (name and post) for the first seconds, the corner marks
    (bug_png_path) all through. Upright clip: png is the stage with the speaker's name, shown all through."""
    w, h, _, has_a = probe(clip)
    up = upright(w, h)
    dur = end - start
    cmd = ['-ss', f'{start:.2f}', '-t', f'{dur:.2f}', '-i', clip, '-loop', '1', '-t', f'{dur:.2f}', '-i', png]
    if up:
        fc = (f'[1:v]scale=1920:1080,fps={FPS},format=yuv420p[st];' + window_chain(0) + f',fps={FPS}[p];'
              f'[st][p]overlay={CX}:{CY},format=yuv420p[v]')
    else:
        show_to = min(dur - 0.3, 7.0)
        fc = picture_chain(0, w, h) + f",fps={FPS}[p];[p][1:v]overlay=0:0:enable='between(t,0.4,{show_to:.2f})'"
        if bug_png_path:
            cmd += ['-loop', '1', '-t', f'{dur:.2f}', '-i', bug_png_path]
            fc += f"[pn];[pn][2:v]overlay=0:0:enable='gt(t,{show_to:.2f})'"
        fc += ',format=yuv420p[v]'
    if has_a:
        fc += (f';[0:a]aresample=48000,aformat=channel_layouts=stereo,afade=t=in:d=0.12,'
               f'afade=t=out:st={max(0, dur - 0.25):.2f}:d=0.25,{LOUD}[a]')
    else:
        fc += f';anullsrc=r=48000:cl=stereo,atrim=0:{dur:.2f}[a]'
    run(cmd + ['-filter_complex', fc, '-map', '[v]', '-map', '[a]', '-t', f'{dur:.2f}'] + ENC + [out])
    return out


def part_studio(out, base, dur, place='', map_box=MAP_BOX, keys=(), key_box=KEY_BOX, ticker=None, clip=None, cuts=None,
                voice=None, clip_audio=False, music=None, intro_map=False, clip_level=0.0):
    """One story screen (see "the studio"): the still base, the moving map, key points fading in one after another, the ticker
    moving, and the clip in its frame. Sound: the narrator over the clip's sound kept low (voice), the clip's own sound
    (clip_audio, for a byte), or the narrator over the music bed (no clip)."""
    mx0, my0, mx1, my1 = map_box
    mdir = f'{os.path.splitext(out)[0]}-map'
    mfps = 15
    upmap.frames(mdir, mx1 - mx0, my1 - my0, int(dur * mfps) + 3, mfps, place=place, intro=intro_map)
    cmd = ['-loop', '1', '-t', f'{dur:.2f}', '-i', base, '-framerate', str(mfps), '-i', os.path.join(mdir, '%04d.png')]
    idx = 2
    fc = [f'[0:v]scale=1920:1080,setsar=1,fps={FPS},format=yuv420p[b0]',
          f'[1:v]fps={FPS},format=rgba[mp]', f'[b0][mp]overlay={mx0}:{my0}:eof_action=repeat[b1]']
    last = 'b1'
    if ticker:
        strip, unit = ticker
        cmd += ['-loop', '1', '-t', f'{dur:.2f}', '-i', strip]
        fc.append(f"[{idx}:v]format=rgba,crop={W - TK_L}:{TK_H}:x='mod(t*130\\,{unit})':y=0[tk]")
        fc.append(f'[{last}][tk]overlay={TK_L}:{TK_Y}[b2]')
        last, idx = 'b2', idx + 1
    kx0, ky0 = key_box[0], key_box[1]
    for k, (png, at, length) in enumerate(keys):
        # Each point stays until the next has faded in over it (no empty card between them); the first of a part that
        # follows another on the same screen (a byte after the narration) is there from its first frame.
        hold = length + (0.35 if k + 1 < len(keys) else 0.0)
        fade_in = '' if (k == 0 and at <= 0.05) else 'fade=t=in:d=0.3:alpha=1,'
        cmd += ['-loop', '1', '-t', f'{hold:.2f}', '-i', png]
        fc.append(f'[{idx}:v]format=rgba,{fade_in}setpts=PTS+{at:.2f}/TB[k{k}]')
        fc.append(f'[{last}][k{k}]overlay={kx0}:{ky0}:eof_action=pass[c{k}]')
        last, idx = f'c{k}', idx + 1
    ai = []
    if clip:
        w, h, _, has_a = probe(clip)
        total = sum(c[1] for c in cuts)
        if total < dur:
            s0, l0 = cuts[-1]
            cuts = cuts[:-1] + [(s0, l0 + dur - total)]
        first = idx
        for s0, l0 in cuts:
            cmd += ['-ss', f'{s0:.2f}', '-t', f'{l0:.2f}', '-i', clip]
            idx += 1
        n = len(cuts)
        for i in range(n):
            fc.append(window_chain(first + i) + f',fps={FPS},format=yuv420p,setpts=PTS-STARTPTS[v{i}]')
            if has_a:
                fc.append(f'[{first + i}:a]aresample=48000,aformat=channel_layouts=stereo,asetpts=PTS-STARTPTS[a{i}]')
            else:
                fc.append(f'anullsrc=r=48000:cl=stereo,atrim=0:{cuts[i][1]:.2f}[a{i}]')
        fc.append(''.join(f'[v{i}][a{i}]' for i in range(n)) + f'concat=n={n}:v=1:a=1[vc][ac]')
        fc.append(f'[{last}][vc]overlay={CX}:{CY}:eof_action=repeat[vv]')
        last = 'vv'
        ai.append('ac')
    fc.append(f'[{last}]trim=0:{dur:.2f},setpts=PTS-STARTPTS,format=yuv420p,fade=t=in:d=0.2[v]')
    if voice:
        cmd += ['-i', voice]
        vi = idx
        idx += 1
    if clip and voice:
        fc.append(f'[ac]volume={clip_level},apad,atrim=0:{dur:.2f},asetpts=PTS-STARTPTS[bed]')
        fc.append(f'[{vi}:a]aresample=48000,aformat=channel_layouts=stereo,adelay=350|350[n]')
        fc.append(f'[bed][n]amix=inputs=2:duration=first:normalize=0,{LOUD}[a]')
    elif clip:
        fc.append(f'[ac]apad,atrim=0:{dur:.2f},asetpts=PTS-STARTPTS,afade=t=in:d=0.12,'
                  f'afade=t=out:st={max(0, dur - 0.25):.2f}:d=0.25,{LOUD}[a]')
    else:
        cmd += music_input(music, dur)
        mi = idx
        fc.append(f'[{mi}:a]aresample=48000,aformat=channel_layouts=stereo,volume=0.16[m]')
        if voice:
            fc.append(f'[{vi}:a]aresample=48000,aformat=channel_layouts=stereo,adelay=400|400[n]')
            fc.append(f'[m][n]amix=inputs=2:duration=first:normalize=0,{LOUD}[a]')
        else:
            fc.append(f'[m]{LOUD}[a]')
    run(cmd + ['-filter_complex', ';'.join(fc), '-map', '[v]', '-map', '[a]', '-t', f'{dur:.2f}'] + ENC + [out])
    subprocess.call(['rm', '-rf', mdir])
    return out


def clip_chain(idx, placement, push=0.0, dur=1.0):
    """The clip for a placement of the studio (studio.BIG or studio.WIN), reframed: a little of the sides and more of the
    bottom cut away, where other outlets' microphones usually are, with the face kept in the upper part. push > 0 moves in
    slowly over the part (a byte's push-in)."""
    _, _, w, h = placement
    # checked on the 31 Dec clips: at 1.3x (1.5x in the small window) from near the top, the microphones and their
    # flags under the speaker's chin fall outside the picture and the face stays whole, with room above the head
    zoom = 1.3 if placement == studio.BIG else 1.5
    sw = int(w * zoom)
    if push:
        sc = f"scale=w='trunc({sw}*(1+{push:.3f}*t/{max(dur, 0.1):.2f})/2)*2':h=-2:eval=frame"
    else:
        sc = f'scale={sw}:-2'
    return (f'[{idx}:v]{sc},crop={w}:{h}:(iw-{w})/2:(ih-{h})*0.17,setsar=1')


def part_shots(out, dur, shots, ctx, clip=None, cuts=None, voice=None, vdelay=0.35, clip_audio=False, music=None,
               whoosh=False, ticker=None, push=0.0, bed=False):
    """One part as a run of shots (studio.py): the graphics layer, the clip in whichever placement each shot uses, the
    ticker, and the sound: the narrator alone over the clip's pictures (voice: the clip's own sound is not used), the
    clip's own sound (clip_audio, a byte), or the narrator over the music bed (no clip, or bed). The first seconds of a
    story (whoosh) get a soft whoosh and the music on its own, gone before the narrator starts. Narration and music are
    levelled apart (FG_NORM, music_gain), so the bed sits MUSIC_UNDER a voice, whatever the mix; BULLETIN_STEMS=dir
    also writes each part's voice, byte and music as their own files, to measure them."""
    base = os.path.splitext(out)[0]
    # shot changes on the graphics layer's own frames, so the picture and its window always change on the same frame
    q = lambda v: round(v * studio.LFPS) / studio.LFPS  # noqa: E731
    shots = [(q(a0), q(a1) if a1 < dur else a1, kind, spec) for a0, a1, kind, spec in shots]
    layer = studio.render_layer(f'{base}-layer.mov', dur, shots, ctx)
    cmd = ['-i', layer]
    fc = [f'[0:v]fps={FPS},format=rgba[g0]']
    last, idx = 'g0', 1
    if clip:
        w, h, _, has_a = probe(clip)
        total = sum(c[1] for c in cuts)
        if total < dur:
            s0, l0 = cuts[-1]
            cuts = cuts[:-1] + [(s0, l0 + dur - total)]
        first = idx
        for s0, l0 in cuts:
            cmd += ['-ss', f'{s0:.2f}', '-t', f'{l0:.2f}', '-i', clip]
            idx += 1
        n = len(cuts)
        for i in range(n):
            fc.append(f'[{first + i}:v]fps={FPS},format=yuv420p,setpts=PTS-STARTPTS[v{i}]')
            if has_a:
                fc.append(f'[{first + i}:a]aresample=48000,aformat=channel_layouts=stereo,asetpts=PTS-STARTPTS[a{i}]')
            else:
                fc.append(f'anullsrc=r=48000:cl=stereo,atrim=0:{cuts[i][1]:.2f}[a{i}]')
        fc.append(''.join(f'[v{i}][a{i}]' for i in range(n)) + f'concat=n={n}:v=1:a=1[vcat][ac]')
        fc.append(f'[vcat]trim=0:{dur:.2f},setpts=PTS-STARTPTS[vc0]')
        # where the clip is in each shot
        spans = {}
        for a0, a1, kind, _ in shots:
            pl = studio.PLACEMENT.get(kind)
            if pl:
                spans.setdefault(pl, []).append((a0, a1))
        places = list(spans)
        if places:
            fc.append(f'[vc0]split={len(places)}' + ''.join(f'[vs{k}]' for k in range(len(places))))
            for k, pl in enumerate(places):
                chain = clip_chain(0, pl, push=push, dur=dur).replace('[0:v]', f'[vs{k}]')
                fc.append(chain + f'[vp{k}]')
                en = '+'.join(f'between(t,{max(0.0, a0 - 0.04):.3f},{a1 + 0.04:.3f})' for a0, a1 in spans[pl])
                fc.append(f"[{last}][vp{k}]overlay={pl[0]}:{pl[1]}:enable='{en}'[o{k}]")
                last = f'o{k}'
        else:
            fc.append('[vc0]nullsink')
    if ticker:
        strip, unit = ticker
        cmd += ['-loop', '1', '-t', f'{dur:.2f}', '-i', strip]
        fc.append(f"[{idx}:v]format=rgba,crop={W - TK_L}:{TK_H}:x='mod((t+{ctx.get('t0', 0.0) - dur:.2f})*130\\,{unit})':y=0[tk]")
        fc.append(f'[{last}][tk]overlay={TK_L}:{TK_Y}[gt]')
        last, idx = 'gt', idx + 1
    fc.append(f'[{last}]trim=0:{dur:.2f},setpts=PTS-STARTPTS,format=yuv420p[v]')
    if voice and clip_audio:
        raise ValueError('narration and the clip\'s own sound never play together')
    mix, stems = [], {}
    # the clip's own sound only in a byte, faded in and out at its edges; under narration it is not used at all
    if clip and clip_audio:
        fc.append(f'[ac]apad,atrim=0:{dur:.2f},asetpts=PTS-STARTPTS,{FG_NORM},'
                  f'afade=t=in:d=0.15,afade=t=out:st={max(0.0, dur - 0.25):.2f}:d=0.25[fg]')
        mix.append('[fg]')
        stems['byte'] = '[fg]'
    elif clip:
        fc.append('[ac]anullsink')
    if voice:
        cmd += ['-i', voice]
        d_ms = int(vdelay * 1000)
        fc.append(f'[{idx}:a]aresample=48000,aformat=channel_layouts=stereo,adelay={d_ms}|{d_ms},apad,atrim=0:{dur:.2f},{FG_NORM}[nv]')
        mix.append('[nv]')
        stems['voice'] = '[nv]'
        idx += 1
    if music and (whoosh or bed or not clip):
        cmd += music_input(music, dur)
        if clip and whoosh and voice and not bed:
            # a story's opening: the music on its own under the sting, then down under the narrator as she starts
            # (kept under her, so the pause before the byte is never silent)
            ga, gu = 10 ** (music_gain(music, MUSIC_ALONE) / 20), 10 ** (music_gain(music, MUSIC_UNDER) / 20)
            v0 = max(0.0, vdelay - 0.45)
            vol = f"volume='{ga:.4f}+({gu:.4f}-{ga:.4f})*min(max((t-{v0:.2f})/0.4,0),1)':eval=frame"
        else:
            vol = f'volume={music_gain(music, MUSIC_UNDER if (voice or clip_audio) else MUSIC_ALONE):.2f}dB'
        fade = f',afade=t=in:d=0.3,afade=t=out:st={max(0.0, dur - 0.5):.2f}:d=0.5'
        fc.append(f'[{idx}:a]aresample=48000,aformat=channel_layouts=stereo,{vol}{fade},atrim=0:{dur:.2f}[mb]')
        mix.append('[mb]')
        stems['music'] = '[mb]'
        idx += 1
    if whoosh and ctx.get('whoosh'):
        cmd += ['-i', ctx['whoosh']]
        fc.append(f'[{idx}:a]aresample=48000,aformat=channel_layouts=stereo,volume=0.5[wh]')
        mix.append('[wh]')
        idx += 1
    stem_dir = os.environ.get('BULLETIN_STEMS')
    outs = []
    if stem_dir and stems:
        os.makedirs(stem_dir, exist_ok=True)
        for name, lab in stems.items():
            fc.append(f'{lab}asplit=2[{name}m][{name}s]')
            mix = [f'[{name}m]' if m == lab else m for m in mix]
            f = os.path.join(stem_dir, f'{os.path.basename(base)}-{name}.wav')
            outs += ['-map', f'[{name}s]', '-t', f'{dur:.2f}', '-ar', '48000', f]
    if not mix:
        fc.append(f'anullsrc=r=48000:cl=stereo,atrim=0:{dur:.2f}[a0]')
        mix = ['[a0]']
    joined = mix[0] if len(mix) == 1 else f'{"".join(mix)}amix=inputs={len(mix)}:duration=longest:normalize=0,'
    fc.append(f'{joined}apad,atrim=0:{dur:.2f},{LIMIT}[a]')
    run(cmd + ['-filter_complex', ';'.join(fc), '-map', '[v]', '-map', '[a]', '-t', f'{dur:.2f}'] + ENC + [out] + outs)
    os.remove(layer)
    return out


def vo_shots(s, number, start, end, who, with_clip=True):
    """The narration's shots: a shot for each key point (a long one split in two), turning through map, big picture and
    studio (map and key points full screen for a story with no clip), so something new is on screen every few seconds."""
    points = [p for p in (s.get('points') or []) if p] or [s['headline']]
    spans = []
    step = (end - start) / len(points)
    for i, ptxt in enumerate(points):
        a, b = start + i * step, start + (i + 1) * step
        if b - a > 9.0:
            m = (a + b) / 2
            spans += [(a, m, ptxt), (m, b, ptxt)]
        else:
            spans.append((a, b, ptxt))
    if not with_clip:
        # no pictures: the district on the map once, then each key point as its own large card with its figure
        out = [(spans[0][0], spans[0][1], 'map', {'place': s.get('place', ''), 'text': spans[0][2], 'headline': s['headline']})]
        for k, (a, b, ptxt) in enumerate(spans[1:]):
            out.append((a, b, 'fact', {'place': s.get('place', ''), 'text': ptxt, 'headline': s['headline'],
                                       'n': f'{k + 2}/{len(spans)}'}))
        return out
    kinds = ['map', 'big', 'studio']
    out = []
    for k, (a, b, ptxt) in enumerate(spans):
        kind = kinds[k % len(kinds)]
        if kind == 'map' and b - a > 6.0 and with_clip:
            out.append((a, a + 5.0, 'map', {'place': s.get('place', ''), 'text': ptxt, 'headline': s['headline']}))
            a, kind = a + 5.0, 'big'
        out.append((a, b, kind, {'place': s.get('place', ''), 'text': ptxt, 'headline': s['headline'], 'foot': who, 'label': 'मुख्य बात'}))
    return out


HOOK_ITEMS = 3
CLOSE_SECONDS = 4.5


def byte_shots(bl, speaker, post, quote, headline, place):
    """A byte's shots: the speaker's name first, then what they say (the quote copied from the source) in large type;
    without a quote, what the story is about under "बयान". A long byte moves the picture into the studio window for its
    second half, so the screen does not stand still. The narration's key points are not repeated here."""
    spec = {'place': place, 'speaker': speaker, 'post': post, 'quote': quote, 'text': '' if quote else headline}
    first = min(3.5, bl / 3)
    shots = [(0.0, first, 'byte', dict(spec, quote='', text=''))]
    if bl > 14.0:
        mid = first + (bl - first) / 2
        shots.append((first, mid, 'byte', spec))
        said = f'“{quote}”' if quote else headline
        shots.append((mid, bl, 'studio', {'place': place, 'headline': speaker, 'text': said, 'label': 'बयान',
                                          'foot': f'{speaker}, {post}' if post else speaker}))
    else:
        shots.append((first, bl, 'byte', spec))
    return shots


# ---------------------------------------------------------------- main

def main():
    if len(sys.argv) != 3:
        raise SystemExit(__doc__)
    plan_path, out = sys.argv[1:]
    with open(plan_path, encoding='utf-8') as fh:
        plan = json.load(fh)
    base = os.path.splitext(out)[0]
    day = plan.get('day', '')
    label = f'UP बुलेटिन  {hindi_date(day)}'.strip()
    music = plan.get('music') or None
    whoosh = make_whoosh(f'{base}-whoosh.wav')
    # Only stories with a clip and a voiced script go in: nothing without narration.
    # A graphics story (kind 'brief', from the site's own reporting on a day with few clips) has no clip: map and key points.
    stories = [s for s in plan['stories'] if s.get('voice') and os.path.exists(s['voice'])
               and (s.get('kind') == 'brief' or os.path.exists(s.get('file', '')))]
    if len(stories) < 3:
        raise SystemExit('fewer than 3 narrated stories: no bulletin')
    parts, chapters, tmp = [], [], []
    clock = [0.0]

    def add(path, chapter=None):
        if chapter:
            chapters.append({'start': round(clock[0], 2), 'title': chapter})
        parts.append(path)
        clock[0] += seconds(path)

    def png(name):
        p = f'{base}-{name}.png'
        tmp.append(p)
        return p

    strip = png('ticker')
    ticker = (strip, ticker_strip(strip, [s['headline'] for s in stories]))

    # 1. The hook: fast cuts of the night's top stories, each its own pictures with its headline in big type, read by the
    # narrator over the music bed (the clips' own sound is not used under her). Then the moving title with the welcome.
    ctx = {'map': studio.Map(), 'day_label': hindi_date(day), 'whoosh': whoosh, 't0': 0.0}
    in_plan = {id(s): s for s in stories}
    run_items = [r for r in plan.get('rundown', []) if r.get('voice') and os.path.exists(r['voice'])
                 and 0 <= r.get('story', -1) < len(plan['stories']) and id(plan['stories'][r['story']]) in in_plan
                 and plan['stories'][r['story']].get('kind') != 'brief'][:HOOK_ITEMS]

    def is_up(f):
        w, h, _, _ = probe(f)
        return upright(w, h)

    for k, r in enumerate(run_items):
        s = plan['stories'][r['story']]
        dur = seconds(s['file'])
        need = seconds(r['voice']) + 0.45
        cut = [(max(0.0, min(dur * 0.35, dur - need)), need)]
        chapter = 'आज की बड़ी खबरें' if k == 0 else None
        if is_up(s['file']):
            spec = {'place': (s.get('place') or '').split(',')[0], 'kicker': f'बड़ी खबर  {k + 1}/{len(run_items)}',
                    'text': r.get('text') or s['headline']}
            add(part_shots(f'{base}-p02-run{k}.mp4', need, [(0.0, need, 'hook', spec)], ctx, clip=s['file'], cuts=cut,
                           voice=r['voice'], vdelay=0.2, music=music, bed=True, whoosh=True, ticker=None), chapter)
        else:
            rp = png(f'rundown{k}')
            rundown_png(rp, label, k, len(run_items), r.get('text') or s['headline'])
            add(part_pictures(s['file'], cut, rp, r['voice'], f'{base}-p02-run{k}.mp4'), chapter)
    iv = plan.get('intro_voice') or ''
    if iv and os.path.exists(iv):
        wd = seconds(iv) + 0.8
        add(part_shots(f'{base}-p03-welcome.mp4', wd, [(0.0, wd, 'title', {'date': hindi_date(day)})], ctx, voice=iv,
                       vdelay=0.35, music=music, whoosh=True, bed=True, ticker=ticker), None if run_items else 'शुरुआत')
    elif not run_items:
        add(part_shots(f'{base}-p03-title.mp4', 3.0, [(0.0, 3.0, 'title', {'date': hindi_date(day)})], ctx, music=music,
                       whoosh=True, ticker=ticker), 'शुरुआत')

    # 3. The stories: a sting with the story's own pictures, the narration in changing shots, the speaker's byte.
    STING = 2.4
    for i, s in enumerate(stories):
        speaker = (s.get('speaker') or '').strip()
        who = f'{speaker}, {s["post"]}' if speaker and s.get('post') else speaker
        place = s.get('place') or ''
        number = f'{i + 1:02d}'
        vo = seconds(s['voice'])
        end = STING + vo + 0.6
        sting = {'place': place, 'headline': s['headline'], 'number': number}
        if s.get('kind') == 'brief':
            shots = [(0.0, STING, 'sting', dict(sting, noclip=True))] + vo_shots(s, number, STING, end, who, with_clip=False)
            add(part_shots(f'{base}-p1{i:02d}b-vo.mp4', end, shots, ctx, voice=s['voice'], vdelay=STING - 0.2, music=music,
                           whoosh=True, ticker=ticker), s['headline'])
            continue
        clip = s['file']
        dur = seconds(clip)
        b0, b1 = pick_byte(clip, dur)
        if not is_up(clip):
            cp = png(f'card{i}')
            story_card_png(cp, day, i, s['headline'])
            add(part_card(cp, 2.0, f'{base}-p1{i:02d}a-card.mp4', music=music, whoosh=whoosh, fade=0.0), s['headline'])
            sp = png(f'strap{i}')
            strap_png(sp, label, s['headline'])
            add(part_pictures(clip, pick_cuts(dur, vo + 0.9, avoid=(b0, b1)), sp, s['voice'], f'{base}-p1{i:02d}b-vo.mp4'))
            bp = png(f'bug{i}')
            bug_png(bp, label)
            if speaker and b1 - b0 >= 4.0:
                npng = png(f'name{i}')
                name_png(npng, label, speaker, s.get('post', ''))
                add(part_byte(clip, b0, b1, npng, f'{base}-p1{i:02d}c-byte.mp4', bug_png_path=bp))
            continue
        shots = [(0.0, STING, 'sting', sting)] + vo_shots(s, number, STING, end, who)
        cuts = pick_cuts(dur, end, avoid=(b0, b1), each=4.0)
        add(part_shots(f'{base}-p1{i:02d}b-vo.mp4', end, shots, ctx, clip=clip, cuts=cuts, voice=s['voice'], vdelay=STING - 0.2,
                       music=music, whoosh=True, ticker=ticker), s['headline'])
        if not speaker:
            n0 = max(0.0, min(dur * 0.6, dur - 7.0))
            n1 = min(dur, n0 + 7.0)
            spec = {'place': place, 'headline': s['headline'], 'text': s['headline'], 'kicker': 'तस्वीरें'}
            add(part_shots(f'{base}-p1{i:02d}c-nat.mp4', n1 - n0, [(0.0, n1 - n0, 'big', spec)], ctx, clip=clip, cuts=[(n0, n1 - n0)],
                           clip_audio=True, ticker=ticker))
        elif b1 - b0 >= 4.0:
            bl = b1 - b0
            shots = byte_shots(bl, speaker, s.get('post') or '', s.get('quote') or '', s['headline'], place)
            add(part_shots(f'{base}-p1{i:02d}c-byte.mp4', bl, shots, ctx, clip=clip, cuts=[(b0, bl)], clip_audio=True,
                           ticker=ticker, push=0.08))

    # 4. The close, moving, music only, fading out at its end.
    q = plan.get('outro') or 'आपके लिए आज की सबसे बड़ी खबर कौन सी है?'
    add(part_shots(f'{base}-p99-close.mp4', CLOSE_SECONDS, [(0.0, CLOSE_SECONDS, 'close', {'text': q})], ctx, music=music,
                   ticker=None), 'आपकी राय')

    lst = f'{base}-list.txt'
    with open(lst, 'w', encoding='utf-8') as fh:
        for p in parts:
            fh.write(f"file '{os.path.abspath(p)}'\n")
    run(['-f', 'concat', '-safe', '0', '-i', lst, '-c', 'copy', '-movflags', '+faststart', out])
    info = {'out': out, 'seconds': round(seconds(out), 1), 'stories': len(stories), 'chapters': chapters,
            'parts': [os.path.basename(p) for p in parts]}
    if os.environ.get('BULLETIN_KEEP_PARTS') != '1':
        for p in parts + [lst]:
            os.remove(p)
    for p in tmp + [whoosh]:
        if os.path.exists(p):
            os.remove(p)
    with open(f'{base}.json', 'w', encoding='utf-8') as fh:
        json.dump(info, fh, ensure_ascii=False)
    print(json.dumps(info, ensure_ascii=False))


if __name__ == '__main__':
    main()
