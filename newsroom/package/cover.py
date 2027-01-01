#!/usr/bin/env python3
"""Cover pictures of a 3D news package (owner 26 Dec 2026: "thumbnail ... apne hisaab se best krdo").

  cover.py spec.json cover.json out_dir
  cover.py --frame reel.mp4 cover.json out_dir   (a daily Reel: cover_v.jpg only, over a frame of the Reel itself)

cover.json: {"title": "...", "photo": "p1" or null}. Writes into out_dir:
  cover_v.jpg  1080x1920  Instagram Reel cover and Facebook Reel/video thumbnail. Everything that matters sits in the
               middle 3:4 (y 240-1680), the part the Instagram profile grid shows.
  thumb_h.jpg  1280x720   YouTube thumbnail of the 16:9 video (under YouTube's 2 MB).

Drawn in the package's own look (navy, red, gold, NewsEdition wordmark). The only picture is the person's own
reuse-allowed photo that the package already shows; no photo credit and no outlet name on the picture (owner's rule).
"""
import json
import os
import re
import sys

from PIL import Image, ImageDraw

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import render4 as R4  # noqa: E402
from pkg_render import Pkg  # noqa: E402
from tall import Tall  # noqa: E402
from render4 import F, tw, A, RED, GOLD, WHITE  # noqa: E402

T = 0.9  # moment of the background light (beams, particles)


def headline_parts(title):
    """The title as (text, colour) words: the fact before the first comma or question in gold, the rest white."""
    title = re.sub(r'\s+', ' ', title or '').strip().rstrip('#').strip()
    m = re.search(r'[,:|।]\s', title)
    if m and 6 <= m.start() <= len(title) - 6:
        first, rest = title[:m.start() + 1], title[m.end():]
        return [(w, GOLD) for w in first.split(' ') if w] + [(w, WHITE) for w in rest.split(' ') if w]
    # no clause break: words with a number or ₹ in gold, else the first few words (the who or what)
    words = [w for w in title.split(' ') if w]
    parts = [(w, GOLD if re.search(r'[\d₹%]', w) else WHITE) for w in words]
    if all(c == WHITE for _, c in parts):
        k = max(1, min(3, len(words) // 3))
        parts = [(w, GOLD if i < k else WHITE) for i, w in enumerate(words)]
    return parts


def lay_lines(parts, font, maxw):
    lines, cur = [], []
    for w, c in parts:
        test = ' '.join(x for x, _ in cur + [(w, c)])
        if cur and tw(test, font) > maxw:
            lines.append(cur)
            cur = [(w, c)]
        else:
            cur.append((w, c))
    if cur:
        lines.append(cur)
    return lines


def fit(parts, face, size, min_size, maxw, max_lines):
    while size > min_size:
        f = F(face, size)
        lines = lay_lines(parts, f, maxw)
        if len(lines) <= max_lines:
            return f, lines
        size -= 4
    f = F(face, min_size)
    lines = lay_lines(parts, f, maxw)
    if len(lines) > max_lines:
        lines = lines[:max_lines]
        last = lines[-1]
        lines[-1] = last[:-1] + [(last[-1][0].rstrip(',?।') + '…', last[-1][1])]
    return f, lines


def draw_lines(d, lines, font, x, y, gap, align='l', width=0, stroke=0):
    asc, desc = font.getmetrics()
    lh = int((asc + desc) * gap)
    sp = tw(' ', font)
    for ln in lines:
        lw = sum(tw(w, font) for w, _ in ln) + sp * (len(ln) - 1)
        cx = x + (width - lw) / 2 if align == 'c' else x
        for w, c in ln:
            d.text((cx + 4, y + 5), w, font=font, fill=(0, 0, 0, 150))
            d.text((cx, y), w, font=font, fill=c, stroke_width=stroke, stroke_fill=(0, 0, 0))
            cx += tw(w, font) + sp
        y += lh
    return y


def hook_text(spec):
    """The package's opening number: '₹25 से ₹500' (before and after) or the single number, else ''."""
    sc = (spec.get('scenes') or [{}])[0]
    if sc.get('type') != 'hook':
        return ''
    if sc.get('seq') and len(sc['seq']) >= 2:
        return f"{sc['seq'][0][0]} से {sc['seq'][-1][0]}"
    return str(sc.get('number') or '').strip()


def base(spec, W, H):
    r = Pkg(spec, W, H)
    im = r.bg.copy()
    d = ImageDraw.Draw(im, 'RGBA')
    r.beams(d, T)
    r.particles(d, T)
    return r, im, d


def tag_row(r, d, x, top, h, right):
    s = r.s
    ft = F('n7', h * 0.52)
    tag = (r.spec.get('tag') or 'बड़ी ख़बर')[:18]
    pw = tw(tag, ft) + 40 * s
    d.rectangle((x, top, x + pw, top + h), fill=RED)
    d.ellipse((x + 13 * s, top + h / 2 - 6 * s, x + 25 * s, top + h / 2 + 6 * s), fill=WHITE)
    d.text((x + 33 * s, top + h / 2), tag, font=ft, fill=WHITE, anchor='lm')
    fw = F('i8', h * 0.62)
    wl = tw('NEWS', fw) + h * 0.5 + tw('EDITION', fw) + h * 0.5
    r.wordmark(d, right - wl, top, h)


def block_h(font, n, gap):
    asc, desc = font.getmetrics()
    return int((asc + desc) * gap) * n


def hook3d(r, hook, maxw, size):
    """A 3D number that fits maxw: (size, width, height)."""
    while size > 60:
        w, h = r.text3d_tex(hook, size, (255, 255, 255), (60, 70, 120), 20).size
        if w <= maxw:
            return size, w, h
        size -= 10
    w, h = r.text3d_tex(hook, size, (255, 255, 255), (60, 70, 120), 20).size
    return size, w, h


def vertical_photo(spec, title, photo, bg, out):
    """The vertical cover like the video (tall.py): the story's place behind, the person large, the headline over the dark lower part."""
    W, H = 1080, 1920
    r = type('TallPkg', (Tall, Pkg), {})(spec, W, H)
    im = r.bg.copy()
    r.backdrop(im, 0, 0, 1, {'bg': bg}, 0.5 if r.has(photo) else 0.3)
    face = r.has(photo)
    if face and r.card_only(photo):
        r.slab(im, r.photo_tex(photo, 540, 600, GOLD, 12), 540, 690, yaw=0.16, depth=46, edge=(150, 92, 0))
    elif face:
        r.hero(im, photo, 0, 0, 1, 1290)
    d = ImageDraw.Draw(im, 'RGBA')
    tag_row(r, d, 60, 290, 64, W - 60)
    font, lines = fit(headline_parts(title), 'h', 128, 76, W - 120, 3 if face else 5)
    text_h = block_h(font, len(lines), 0.98)
    y = 1640 - text_h - 30 if face else 400 + max(0, (1640 - 400 - text_h) // 2)
    shade = Image.new('L', (1, H), 0)
    for yy in range(H):
        shade.putpixel((0, yy), int(max(0, min(1, (yy - (y - 260)) / 260)) * 215))
    im.paste(Image.new('RGB', (W, H), (9, 20, 46)), (0, 0), shade.resize((W, H)))
    d = ImageDraw.Draw(im, 'RGBA')
    nm = (spec['photos'].get(photo) or {}).get('name', '') if face else ''
    if nm:
        f = F('h', 50)
        w = tw(nm, f) + 60
        d.rectangle((60, y - 96, 60 + w, y - 16), fill=RED)
        d.text((90, y - 56), nm, font=f, fill=WHITE, anchor='lm')
    draw_lines(d, lines, font, 60, y, 0.98, width=W - 120, stroke=3)
    im.save(os.path.join(out, 'cover_v.jpg'), quality=90)


def vertical(spec, title, photo, out):
    bg = next((k for k in [(spec.get('scenes') or [{}])[0].get('bg'), *(spec.get('photos') or {})] if k and re.match(r'b\d$', k) and k in (spec.get('photos') or {})), None)
    if bg:
        return vertical_photo(spec, title, photo, bg, out)
    W, H = 1080, 1920
    r, im, d = base(spec, W, H)
    # the Instagram grid shows the middle 3:4: y 240..1680
    tag_row(r, d, 60, 290, 64, W - 60)
    top, bottom = 400, 1640
    hook = hook_text(spec)
    face = bool(photo and r.has(photo))
    if hook and all(n in title for n in re.findall(r'[\d₹%.,]+\d', hook)) and face:
        hook = ''  # the title already says it, and the photo carries the picture
    parts = headline_parts(title)
    if face:
        vis_h = 600
        font, lines = fit(parts, 'h', 112, 70, W - 120, 3)
    elif hook:
        size, hw, vis_h = hook3d(r, hook, W - 140, 260)
        font, lines = fit(parts, 'h', 112, 70, W - 120, 4)
    else:
        vis_h = 0
        font, lines = fit(parts, 'h', 150, 84, W - 120, 5)
    text_h = block_h(font, len(lines), 0.98)
    gap = 60 if vis_h else 0
    y = top + max(0, (bottom - top - vis_h - gap - text_h - 40) // 2)
    if face:
        box = (240, y, 840, y + vis_h)
        r.photo_card(im, d, photo, box, 1.0, radius=22)
        nm = (spec['photos'].get(photo) or {}).get('name', '')
        if nm:
            d.text((540, box[3] - 44), nm, font=F('h', 44), fill=WHITE, anchor='mm', stroke_width=2, stroke_fill=(0, 0, 0))
    elif hook:
        r.text3d(im, hook, size, (540, y + vis_h / 2), (255, 255, 255), (60, 70, 120), 20)
    y += vis_h + gap
    end = draw_lines(d, lines, font, 60, y, 0.98, align='c', width=W - 120, stroke=2)
    d.rectangle((W / 2 - 90, min(end + 14, 1660), W / 2 + 90, min(end + 24, 1670)), fill=RED)
    im.save(os.path.join(out, 'cover_v.jpg'), quality=90)


def horizontal(spec, title, photo, out):
    W, H = 1280, 720
    r, im, d = base(spec, W, H)
    tag_row(r, d, 36, 30, 48, W - 36)
    hook = hook_text(spec)
    face = bool(photo and r.has(photo))
    if hook and all(n in title for n in re.findall(r'[\d₹%.,]+\d', hook)):
        hook = ''  # the title already says it
    parts = headline_parts(title)
    if face:
        r.photo_card(im, d, photo, (40, 110, 470, 690), 1.0, radius=18)
        x0, maxw = 510, W - 550
        font, lines = fit(parts, 'h', 96, 54, maxw, 4)
        text_h = block_h(font, len(lines), 0.98)
        y = 110 + max(0, (580 - text_h) // 2)
        draw_lines(d, lines, font, x0, y, 0.98, stroke=2)
    else:
        vis_h = 0
        if hook:
            size, hw, vis_h = hook3d(r, hook, W - 160, 190)
        font, lines = fit(parts, 'h', 104 if not hook else 84, 54, W - 120, 3 if not hook else 2)
        text_h = block_h(font, len(lines), 0.98)
        gap = 20 if vis_h else 0
        y = 110 + max(0, (590 - vis_h - gap - text_h) // 2)
        if hook:
            r.text3d(im, hook, size, (W / 2, y + vis_h / 2), (255, 255, 255), (60, 70, 120), 20)
            y += vis_h + gap
        draw_lines(d, lines, font, 60, y, 0.98, align='c', width=W - 120, stroke=2)
    im.save(os.path.join(out, 'thumb_h.jpg'), quality=88)


def frame_cover(video, title, out):
    """A daily Reel's cover: a darkened frame of the Reel itself, the headline big in the middle 3:4, the wordmark."""
    import subprocess
    import tempfile
    from PIL import ImageFilter
    W, H = 1080, 1920
    r, im, d = base({'scenes': [], 'photos': {}, 'tag': 'ख़बर'}, W, H)
    with tempfile.TemporaryDirectory() as tmp:
        f = os.path.join(tmp, 'f.jpg')
        for at in ('1.5', '0.5', '0'):
            subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-ss', at, '-i', video, '-frames:v', '1', '-vf', f'scale={W}:{H}', f], check=False)
            if os.path.exists(f) and os.path.getsize(f) > 2000:
                break
        if os.path.exists(f):
            fr = Image.open(f).convert('RGB').resize((W, H))
            fr = fr.filter(ImageFilter.GaussianBlur(16))
            im = Image.blend(im, fr, 0.4)
            d = ImageDraw.Draw(im, 'RGBA')
    d.rectangle((0, 0, W, H), fill=(4, 10, 24, 110))
    tag_row(r, d, 60, 290, 64, W - 60)
    font, lines = fit(headline_parts(title), 'h', 150, 84, W - 120, 5)
    text_h = block_h(font, len(lines), 0.98)
    y = 400 + max(0, (1640 - 400 - text_h - 40) // 2)
    end = draw_lines(d, lines, font, 60, y, 0.98, align='c', width=W - 120, stroke=2)
    d.rectangle((W / 2 - 90, min(end + 14, 1660), W / 2 + 90, min(end + 24, 1670)), fill=RED)
    im.save(os.path.join(out, 'cover_v.jpg'), quality=90)


def main():
    R4.TICKER = ' '
    if sys.argv[1] == '--frame':
        c = json.load(open(sys.argv[3]))
        os.makedirs(sys.argv[4], exist_ok=True)
        frame_cover(sys.argv[2], c.get('title') or '', sys.argv[4])
        print('cover:', os.path.join(sys.argv[4], 'cover_v.jpg'))
        return
    spec = json.load(open(sys.argv[1]))
    c = json.load(open(sys.argv[2]))
    out = sys.argv[3]
    os.makedirs(out, exist_ok=True)
    title, photo = c.get('title') or '', c.get('photo')
    vertical(spec, title, photo, out)
    horizontal(spec, title, photo, out)
    print('covers:', os.path.join(out, 'cover_v.jpg'), os.path.join(out, 'thumb_h.jpg'))


if __name__ == '__main__':
    main()
