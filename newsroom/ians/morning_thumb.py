#!/usr/bin/env python3
"""The morning UP bulletin's YouTube thumbnail (1 Jan 2027): morning_thumb.py spec.json out.jpg [clip.mp4]

spec.json: {"date": "2 जनवरी", "count": 14, "lines": ["...", "...", "..."]}. 1280x720, in the bulletin's own look: the date and the number of
stories large on the left, three headlines under them, a frame of the lead clip on the right (without a clip, the plain backdrop).
"""
import json
import os
import subprocess
import sys

from PIL import Image, ImageDraw

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import ians_bulletin as B  # noqa: E402
from render4 import F, tw, RED, GOLD, WHITE  # noqa: E402

W, H = 1280, 720


def frame(clip):
    """One frame of the clip, cropped to the right-hand panel, or None."""
    try:
        w, h, dur, _ = B.probe(clip)
        tmp = clip + '.thumb.png'
        subprocess.run(['ffmpeg', '-y', '-v', 'error', '-ss', f'{dur * 0.4:.2f}', '-i', clip, '-frames:v', '1', tmp], check=True)
        im = Image.open(tmp).convert('RGB')
        os.remove(tmp)
        pw, ph = 470, H
        k = max(pw / im.width, ph / im.height)
        im = im.resize((max(pw, round(im.width * k)), max(ph, round(im.height * k))), Image.LANCZOS)
        x = (im.width - pw) // 2
        return im.crop((x, 0, x + pw, ph))
    except Exception as e:  # noqa: BLE001
        print('thumbnail without a picture:', str(e)[:100])
        return None


def main():
    spec_path, out = sys.argv[1:3]
    with open(spec_path, encoding='utf-8') as fh:
        spec = json.load(fh)
    img = B.backdrop().convert('RGB').resize((W, H), Image.LANCZOS)
    pic = frame(sys.argv[3]) if len(sys.argv) > 3 and os.path.exists(sys.argv[3]) else None
    right = W - 40
    if pic:
        img.paste(pic, (W - pic.width, 0))
        right = W - pic.width - 30
    d = ImageDraw.Draw(img)
    if pic:
        d.rectangle((W - pic.width - 8, 0, W - pic.width, H), fill=GOLD)
    f = F('h', 76)
    d.rectangle((40, 40, 40 + tw(spec['date'], f) + 60, 160), fill=RED)
    d.text((70, 100), spec['date'], font=f, fill=WHITE, anchor='lm')
    d.text((40, 250), f"UP की {spec['count']}", font=F('h', 112), fill=WHITE, anchor='lm')
    d.text((40, 372), 'बड़ी खबरें', font=F('h', 112), fill=GOLD, anchor='lm')
    y = 452
    for line in spec.get('lines', [])[:3]:
        font, got, lh = B.fit(line, (44, 40, 36, 32), right - 80, 1)
        d.rectangle((40, y + 10, 52, y + 56), fill=RED)
        d.text((72, y + 33), got[0], font=font, fill=WHITE, anchor='lm')
        y += 78
    img.save(out, 'JPEG', quality=90)
    print('thumbnail', out, os.path.getsize(out), 'bytes')


if __name__ == '__main__':
    main()
