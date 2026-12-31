#!/usr/bin/env python3
"""The daily UP bulletin as one long 16:9 video (owner 31 Dec 2026, YouTube monetization plan, "Taiyaar karo"; ians/bulletin.mjs).

  ians_bulletin.py plan.json out.mp4        writes out.mp4 (1920x1080, 30 fps) and out.json {seconds, clips, chapters}

plan.json: {"hook": "...", "outro": "...", "day": "YYYY-MM-DD", "intro_voice": "a.mp3", "intro_text": "...",
            "signoff_voice": "b.mp3", "clips": [{"file": "c.mp4", "headline": "...", "chapter": "...",
                                                 "voice": "v.mp3", "voice_text": "..."}]}

Order: an opening card (the hook, "UP बुलेटिन" and the date over the first clip's pictures, blurred) while the narrator reads the
intro; then for every clip the narrator's line over a stretch of that clip's own pictures (its sound low), then the clip itself
with its headline in a lower third and its number (2/8); last, the closing question with "सब्सक्राइब करें" while the sign-off
voice plays. Each clip is shown whole (fitted, never cropped) over a blurred copy of itself. No agency credit on screen (owner
30 Dec 2026). The parts are encoded alike and joined without a second encode. A chapter starts at each clip's narrator line.
At most about 14 minutes: longer clips are cut so the whole stays inside.
"""
import json
import os
import subprocess
import sys

from PIL import Image, ImageDraw

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, '..', 'package'))
from render4 import F, tw, RED, GOLD, NAVY, WHITE  # noqa: E402

W, H = 1920, 1080
TOTAL_MAX = 840.0
MONTHS = ['जनवरी', 'फ़रवरी', 'मार्च', 'अप्रैल', 'मई', 'जून', 'जुलाई', 'अगस्त', 'सितंबर', 'अक्टूबर', 'नवंबर', 'दिसंबर']
ENC = ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '23', '-maxrate', '5000k', '-bufsize', '10000k', '-r', '30',
       '-pix_fmt', 'yuv420p', '-g', '60', '-c:a', 'aac', '-b:a', '128k', '-ar', '44100', '-ac', '2']


def probe(path):
    out = subprocess.check_output(['ffprobe', '-v', 'error', '-show_entries', 'stream=codec_type:format=duration', '-of', 'json', path])
    j = json.loads(out)
    return float(j.get('format', {}).get('duration') or 0), any(s.get('codec_type') == 'audio' for s in j.get('streams', []))


def seconds(path):
    return probe(path)[0]


def hindi_date(day):
    try:
        _, m, d = (int(x) for x in day.split('-'))
        return f'{d} {MONTHS[m - 1]}'
    except (ValueError, IndexError):
        return ''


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
            return font, got, int(size * 1.3)
    font = F(kind, sizes[-1])
    got = (lines_for(text, font, maxw, 99) or [text])[:most]
    got[-1] = got[-1].rstrip('.,') + '…'
    return font, got, int(sizes[-1] * 1.3)


def brand(d, label):
    """Top left the wordmark, top right the show's label."""
    d.rectangle((40, 36, 420, 112), fill=NAVY + (215,))
    fm = F('n9', 46)
    d.text((62, 50), 'News', font=fm, fill=RED)
    d.text((62 + tw('News', fm), 50), 'Edition', font=fm, fill=WHITE)
    fl = F('h', 38)
    lw = tw(label, fl) + 56
    d.rectangle((W - 40 - lw, 36, W - 40, 112), fill=RED + (235,))
    d.text((W - 40 - lw / 2, 74), label, font=fl, fill=WHITE, anchor='mm')


def lower_third(png, label, headline, badge=None, kicker=None):
    img = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    brand(d, label)
    font, got, lh = fit(headline, (54, 50, 46, 42, 38), W - 360 if badge else W - 200, 2)
    box_h = 46 + lh * len(got) + (44 if kicker else 0)
    top = H - 60 - box_h
    d.rectangle((60, top, W - 60, H - 60), fill=NAVY + (228,))
    d.rectangle((60, top, 72, H - 60), fill=RED + (255,))
    x = 104
    if badge:
        fb = F('n9', 44)
        bw = tw(badge, fb) + 40
        d.rectangle((x, top + 26, x + bw, top + 26 + 64), fill=RED + (255,))
        d.text((x + bw / 2, top + 58), badge, font=fb, fill=WHITE, anchor='mm')
        x += bw + 28
    y = top + 22
    if kicker:
        d.text((x, y), kicker, font=F('h', 32), fill=GOLD)
        y += 44
    for i, ln in enumerate(got):
        d.text((x, y + i * lh), ln, font=font, fill=GOLD if (i == 0 and not kicker) else WHITE)
    img.save(png)


def card(png, label, big, small, foot=None):
    """A full card: the big line in gold in the middle, a smaller line under it, an optional strip at the bottom."""
    img = Image.new('RGBA', (W, H), (4, 8, 18, 150))
    d = ImageDraw.Draw(img)
    brand(d, label)
    fb, gb, lb = fit(big, (96, 86, 76, 68, 60), W - 300, 3)
    fs, gs, ls = fit(small, (46, 42, 38, 34), W - 400, 4) if small else (None, [], 0)
    total = lb * len(gb) + (40 + ls * len(gs) if gs else 0)
    y = (H - total) // 2 - 20
    for i, ln in enumerate(gb):
        d.text((W / 2, y + i * lb + lb / 2), ln, font=fb, fill=GOLD, anchor='mm', stroke_width=2, stroke_fill=(0, 0, 0))
    y += lb * len(gb) + 40
    for i, ln in enumerate(gs):
        d.text((W / 2, y + i * ls + ls / 2), ln, font=fs, fill=WHITE, anchor='mm')
    if foot:
        d.rectangle((0, H - 110, W, H), fill=RED + (235,))
        d.text((W / 2, H - 55), foot, font=F('h', 46), fill=WHITE, anchor='mm')
    img.save(png)


def render(clip, start, dur, png, out, *, voice=None, own=1.0, blur_only=False):
    """dur seconds of clip from start, framed 16:9 with png on top. With voice: the clip's sound at `own` under the voice."""
    _, has_audio = probe(clip)
    fg = '' if blur_only else ('[0:v]scale=1920:1080:force_original_aspect_ratio=decrease,setsar=1[fg];'
                                '[bg][fg]overlay=(W-w)/2:(H-h)/2[base];')
    base = '[bg]' if blur_only else '[base]'
    dim = '-0.35' if blur_only else '-0.22'
    vf = (f'[0:v]scale=1920:1080:force_original_aspect_ratio=increase,crop=1920:1080,boxblur=24:2,eq=brightness={dim},setsar=1[bg];'
          f'{fg}{base}[1:v]overlay=0:0,fps=30,format=yuv420p[v]')
    cmd = ['ffmpeg', '-y', '-v', 'error', '-ss', f'{start:.2f}', '-t', f'{dur:.2f}', '-i', clip, '-loop', '1', '-t', f'{dur:.2f}', '-i', png]
    n = 2
    if not has_audio:
        cmd += ['-f', 'lavfi', '-t', f'{dur:.2f}', '-i', 'anullsrc=r=44100:cl=stereo']
        src = f'[{n}:a]'
        n += 1
    else:
        src = '[0:a]'
    af = f'{src}aresample=44100,aformat=channel_layouts=stereo,volume={own}[a0];'
    if voice:
        cmd += ['-i', voice]
        af += (f'[{n}:a]aresample=44100,aformat=channel_layouts=stereo,adelay=400|400,volume=1.6[vo];'
               f'[a0][vo]amix=inputs=2:duration=first:normalize=0[a]')
    else:
        af += '[a0]anull[a]'
    cmd += ['-filter_complex', vf + ';' + af, '-map', '[v]', '-map', '[a]', '-t', f'{dur:.2f}'] + ENC + [out]
    subprocess.check_call(cmd)
    return out


def main():
    if len(sys.argv) != 3:
        raise SystemExit(__doc__)
    plan_path, out = sys.argv[1:]
    with open(plan_path, encoding='utf-8') as fh:
        plan = json.load(fh)
    clips = [c for c in plan['clips'] if os.path.exists(c['file'])]
    if len(clips) < 3:
        raise SystemExit('a bulletin takes at least 3 clips')
    base = os.path.splitext(out)[0]
    label = f'UP बुलेटिन  {hindi_date(plan.get("day", ""))}'.strip()
    lens = [seconds(c['file']) for c in clips]
    cap = 140.0
    while sum(min(l, cap) for l in lens) > TOTAL_MAX - 20 * len(clips) and cap > 40:
        cap -= 5
    parts, chapters, t = [], [], 0.0
    tmp = []

    def add(path, chapter=None):
        nonlocal t
        if chapter:
            chapters.append({'start': round(t, 2), 'title': chapter})
        parts.append(path)
        t += seconds(path)

    # Opening card over the first clip's pictures, with the narrator's intro.
    iv = plan.get('intro_voice') or ''
    iv = iv if iv and os.path.exists(iv) else None
    dur0 = max(6.0, (seconds(iv) + 1.2) if iv else 6.0)
    png = f'{base}-open.png'
    card(png, label, plan.get('hook', ''), plan.get('intro_text', '') if iv else '')
    tmp.append(png)
    first_len = lens[0]
    add(render(clips[0]['file'], max(0.0, min(first_len * 0.4, first_len - dur0)), min(dur0, first_len) if first_len >= dur0 else first_len,
               png, f'{base}-p-open.mp4', voice=iv, own=0.1, blur_only=True), 'शुरुआत: ' + plan.get('hook', 'आज की बड़ी खबरें'))

    n = len(clips)
    for i, (c, l) in enumerate(zip(clips, lens)):
        badge = f'{i + 1}/{n}'
        v = c.get('voice') or ''
        chap = c.get('chapter') or c['headline']
        if i > 0 and v and os.path.exists(v):
            seg = min(l, seconds(v) + 1.0)
            png = f'{base}-n{i}.png'
            lower_third(png, label, c.get('voice_text', ''), badge=badge, kicker='आगे की खबर')
            tmp.append(png)
            add(render(c['file'], max(0.0, min(l * 0.45, l - seg)), seg, png, f'{base}-p-n{i}.mp4', voice=v, own=0.12), chap)
            chap = None
        png = f'{base}-c{i}.png'
        lower_third(png, label, c['headline'], badge=badge)
        tmp.append(png)
        add(render(c['file'], 0.0, min(l, cap), png, f'{base}-p-c{i}.mp4'), chap)

    # Closing card over the last clip's last seconds, with the sign-off voice.
    sv = plan.get('signoff_voice') or ''
    sv = sv if sv and os.path.exists(sv) else None
    dur1 = max(6.0, (seconds(sv) + 1.2) if sv else 6.0)
    png = f'{base}-end.png'
    card(png, label, plan.get('outro', ''), 'कमेंट में अपनी राय लिखिए', foot='हर रात UP की बड़ी खबरें: सब्सक्राइब करें News Edition')
    tmp.append(png)
    ll = lens[-1]
    add(render(clips[-1]['file'], max(0.0, ll - dur1), min(dur1, ll), png, f'{base}-p-end.mp4', voice=sv, own=0.1, blur_only=True), 'आपकी राय')

    lst = f'{base}-list.txt'
    with open(lst, 'w', encoding='utf-8') as fh:
        for p in parts:
            fh.write(f"file '{os.path.abspath(p)}'\n")
    subprocess.check_call(['ffmpeg', '-y', '-v', 'error', '-f', 'concat', '-safe', '0', '-i', lst, '-c', 'copy', '-movflags', '+faststart', out])
    for p in parts + tmp + [lst]:
        os.remove(p)
    info = {'out': out, 'seconds': round(seconds(out), 1), 'clips': n, 'chapters': chapters}
    with open(f'{base}.json', 'w', encoding='utf-8') as fh:
        json.dump(info, fh, ensure_ascii=False)
    print(json.dumps(info, ensure_ascii=False))


if __name__ == '__main__':
    main()
