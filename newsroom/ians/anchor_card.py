#!/usr/bin/env python3
"""Graphics over the NewsEdition walking anchor (owner 31 Dec 2026: "anchor ko walking movement me news present krni hai").

  anchor_card.py in.mp4 "spoken line" out.mp4 [--label "आज की बड़ी ख़बर"]

Writes a 1080x1920 H.264/AAC MP4 (30 fps, 44.1 kHz stereo, loudness evened): the anchor clip fills the frame, the NewsEdition
wordmark top left, an optional red label, the spoken line as a Hindi subtitle near the bottom and the newsedition.in strip.
"""
import argparse
import os
import subprocess
import sys

from PIL import Image, ImageDraw

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
sys.path.insert(0, os.path.join(HERE, '..', 'package'))
from render4 import F, tw, RED, GOLD, NAVY, WHITE  # noqa: E402
from ians_reel import fit  # noqa: E402

W, H = 1080, 1920


def card(text, label, png):
    img = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    # wordmark on a small navy plate, top left
    fm = F('n9', 50)
    d.rounded_rectangle((40, 60, 80 + tw('NewsEdition', fm), 140), radius=14, fill=NAVY + (215,))
    d.text((60, 72), 'News', font=fm, fill=RED)
    d.text((60 + tw('News', fm), 72), 'Edition', font=fm, fill=WHITE)
    if label:
        fl = F('n9', 40)
        lw = tw(label, fl)
        d.rounded_rectangle((40, 160, 80 + lw, 222), radius=10, fill=RED + (240,))
        d.text((60, 167), label, font=fl, fill=WHITE)
    if text:
        font, lines, lh = fit(' '.join(text.split()), (60, 54, 48, 44), W - 160, 3, 'n9')
        top = H - 130 - lh * len(lines) - 40
        d.rounded_rectangle((50, top, W - 50, H - 130), radius=18, fill=(0, 0, 0, 150))
        for i, ln in enumerate(lines):
            d.text((W / 2, top + 20 + i * lh + lh / 2), ln, font=font, fill=GOLD if i == 0 else WHITE, anchor='mm', stroke_width=2, stroke_fill=(0, 0, 0))
    d.rectangle((0, H - 90, W, H), fill=NAVY + (220,))
    d.rectangle((0, H - 96, W, H - 90), fill=RED + (255,))
    d.text((W / 2, H - 45), 'newsedition.in', font=F('n7', 36), fill=WHITE, anchor='mm')
    img.save(png)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('src')
    ap.add_argument('text')
    ap.add_argument('out')
    ap.add_argument('--label', default='')
    a = ap.parse_args()
    png = os.path.splitext(a.out)[0] + '-card.png'
    card(a.text, a.label, png)
    chain = (f'[0:v]scale={W}:{H}:force_original_aspect_ratio=increase,crop={W}:{H},fps=30,setsar=1[b];'
             f'[b][1:v]overlay=0:0,format=yuv420p[v];[0:a]loudnorm=I=-16:TP=-1.5:LRA=11,aresample=44100,aformat=channel_layouts=stereo[a]')
    subprocess.check_call(['ffmpeg', '-y', '-v', 'error', '-i', a.src, '-i', png, '-filter_complex', chain, '-map', '[v]', '-map', '[a]',
                           '-c:v', 'libx264', '-preset', 'medium', '-crf', '19', '-r', '30', '-c:a', 'aac', '-b:a', '160k',
                           '-movflags', '+faststart', a.out])
    os.remove(png)


if __name__ == '__main__':
    main()
