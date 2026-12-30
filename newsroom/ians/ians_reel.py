#!/usr/bin/env python3
"""An IANS video clip as a NewsEdition vertical Reel / Short (owner 30 Dec 2026: "IANS se mujhe access mila hai video lene ka
to tum news edition k youtube / Instagram / facebook / twitter k liye videos/ shots lo .. and usse connect krlo", then
"Unhone post ki bhi permission de di hai").

  ians_reel.py clip.mp4 "Hindi headline" out.mp4 [--max 180]

Writes a 1080x1920 H.264/AAC MP4: the clip's own picture fills the frame softly blurred and darkened, the clip itself sits
in the middle (whole, never cropped), the headline in a band at the top with the NewsEdition wordmark, and the credit
"Video: IANS" in a chip under the picture, on screen for the whole video (the credit promised to IANS in our 30 Dec mail).
The clip's own sound is kept. Longer clips are cut at --max seconds (default 180, the Reel and Short limit).
"""
import json
import os
import subprocess
import sys

from PIL import Image, ImageDraw

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, '..', 'package'))
from render4 import F, tw, RED, GOLD, NAVY, WHITE  # noqa: E402

W, H = 1080, 1920
BOX_TOP, BOX_BOTTOM = 470, 1560  # where the clip itself is placed (fitted inside, centred)
CREDIT = 'Video: IANS'


def probe(path):
    out = subprocess.check_output(['ffprobe', '-v', 'error', '-show_entries', 'stream=codec_type,width,height:format=duration', '-of', 'json', path])
    j = json.loads(out)
    v = next((s for s in j.get('streams', []) if s.get('codec_type') == 'video'), None)
    a = any(s.get('codec_type') == 'audio' for s in j.get('streams', []))
    if not v:
        raise SystemExit('no video stream in the clip')
    return int(v['width']), int(v['height']), float(j.get('format', {}).get('duration') or 0), a


def lines_for(title, font, maxw, most):
    words, lines, cur = title.split(), [], ''
    for w in words:
        t = (cur + ' ' + w).strip()
        if cur and tw(t, font) > maxw:
            lines.append(cur)
            cur = w
        else:
            cur = t
    if cur:
        lines.append(cur)
    return lines if len(lines) <= most else None


def overlay(title, clip_box, png):
    img = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    # top band: wordmark and headline
    d.rectangle((0, 0, W, 430), fill=NAVY + (235,))
    d.rectangle((0, 430, W, 440), fill=RED + (255,))
    fm = F('n9', 54)
    x = 60
    d.text((x, 70), 'News', font=fm, fill=RED)
    d.text((x + tw('News', fm), 70), 'Edition', font=fm, fill=WHITE)
    title = ' '.join((title or '').split())
    font, lines, lh = None, None, 0
    for size in (84, 76, 68, 62, 56, 50):  # the largest size whose lines fit the band (y 165 to 420)
        font = F('h', size)
        lh = int(size * 1.3)
        lines = lines_for(title, font, W - 120, max(1, 255 // lh))
        if lines:
            break
    if not lines:  # very long headline: cut at the smallest size
        lines = (lines_for(title, font, W - 120, 99) or [title])[:max(1, 255 // lh)]
        lines[-1] = lines[-1].rstrip('.,') + '…'
    y = 165 + (255 - lh * len(lines)) // 2
    for i, ln in enumerate(lines):
        d.text((60, y + i * lh), ln, font=font, fill=GOLD if i == 0 else WHITE, stroke_width=2, stroke_fill=(0, 0, 0))
    # credit chip under the picture, always on screen
    fc = F('n7', 40)
    cw = tw(CREDIT, fc) + 56
    cy = min(clip_box[3] + 24, H - 140)
    d.rounded_rectangle((W - 60 - cw, cy, W - 60, cy + 70), radius=35, fill=(0, 0, 0, 190), outline=WHITE + (200,), width=2)
    d.text((W - 60 - cw / 2, cy + 35), CREDIT, font=fc, fill=WHITE, anchor='mm')
    # bottom strip
    d.rectangle((0, H - 90, W, H), fill=NAVY + (220,))
    d.text((W / 2, H - 45), 'newsedition.in', font=F('n7', 36), fill=WHITE, anchor='mm')
    img.save(png)


def main():
    args = sys.argv[1:]
    most = 180.0
    if '--max' in args:
        i = args.index('--max')
        most = float(args[i + 1])
        del args[i:i + 2]
    if len(args) != 3:
        raise SystemExit(__doc__)
    clip, title, out = args
    w, h, dur, has_audio = probe(clip)
    if dur < 3:
        raise SystemExit(f'clip too short ({dur:.1f} s)')
    bw, bh = W, BOX_BOTTOM - BOX_TOP
    scale = min(bw / w, bh / h)
    fw, fh = int(w * scale) // 2 * 2, int(h * scale) // 2 * 2
    fx, fy = (W - fw) // 2, BOX_TOP + (bh - fh) // 2
    png = os.path.splitext(out)[0] + '-overlay.png'
    overlay(title, (fx, fy, fx + fw, fy + fh), png)
    t = min(dur, most)
    graph = (
        f'[0:v]scale={W}:{H}:force_original_aspect_ratio=increase,crop={W}:{H},boxblur=30:2,eq=brightness=-0.22[bg];'
        f'[0:v]scale={fw}:{fh}[fg];[bg][fg]overlay={fx}:{fy}[v1];[v1][1:v]overlay=0:0,format=yuv420p[v]'
    )
    cmd = ['ffmpeg', '-y', '-v', 'error', '-t', f'{t:.2f}', '-i', clip, '-i', png]
    if not has_audio:  # Instagram and Facebook want a sound track: add silence
        cmd += ['-f', 'lavfi', '-t', f'{t:.2f}', '-i', 'anullsrc=r=44100:cl=stereo']
    cmd += ['-filter_complex', graph, '-map', '[v]', '-map', '0:a:0' if has_audio else '2:a', '-c:a', 'aac', '-b:a', '128k', '-ar', '44100']
    # X takes videos of at most 140 s and (through the site) 25 MB: up to 140 s the picture's bit rate keeps the file near 23 MB.
    kbps = 4000 if t > 140 else max(900, min(4000, int(23 * 8 * 1024 / t) - 160))
    cmd += ['-c:v', 'libx264', '-preset', 'medium', '-crf', '22', '-maxrate', f'{kbps}k', '-bufsize', f'{kbps * 2}k', '-r', '30', '-movflags', '+faststart', '-shortest', out]
    subprocess.check_call(cmd)
    os.remove(png)
    print(json.dumps({'out': out, 'seconds': round(t, 1), 'source': f'{w}x{h}', 'cut': dur > most}))


if __name__ == '__main__':
    main()
