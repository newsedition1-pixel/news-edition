#!/usr/bin/env python3
"""An IANS video clip as a NewsEdition vertical Reel / Short (owner 30 Dec 2026: "IANS se mujhe access mila hai video lene ka
to tum news edition k youtube / Instagram / facebook / twitter k liye videos/ shots lo .. and usse connect krlo", then
"Unhone post ki bhi permission de di hai").

  ians_reel.py clip.mp4 "Hindi headline" out.mp4 [--max 180] [--captions captions.json] [--no-hook] [--no-cta]
              [--hook "words" --label "tag"] [--cta "question"] [--no-bar]
(--hook/--label/--cta/--no-bar are for the parts of an IANS news package, ians_package.py.)

Writes a 1080x1920 H.264/AAC MP4: the headline in a band at the top with the NewsEdition wordmark, and under it the clip. A
vertical clip fills the frame from edge to edge (a little is cut at its top and more at its bottom, so a speaker's head stays in);
a wide clip is shown 4:3 over its own picture, blurred and darkened. No agency credit on screen (owner 30 Dec
2026: "IANS ka credit mention mat kro", then "Phir bhi hata do" after hearing that the 30 Dec mail to IANS promised one).
The clip's own sound is kept. Longer clips are cut at --max seconds (default 180, the Reel and Short limit).

Growth look (owner 30 Dec 2026, "konsa topic, content stragegy / kaise hooks se ... vo tum dekho", plan approved "haan krdo"):
  - the hook: for the first 1.6 seconds the statement's words (the text inside “…” of the headline, else the headline) stand big
    over the dimmed clip, so the scroll stops on the line, while the speaker's own voice already plays;
  - captions: with --captions, the spoken words in Hindi under the speaker ([{"start": s, "end": s, "text": "..."}], from the
    site's speech-to-text), cut into short pieces, since most people watch without sound;
  - a thin red bar along the bottom shows how much is left;
  - the ask: in the last 2.5 seconds "आप सहमत हैं? कमेंट में बताइए" (for a statement; else "आपकी क्या राय है?") and "फॉलो करें News Edition" under the clip.
"""
import json
import os
import re
import subprocess
import sys

from PIL import Image, ImageDraw

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, '..', 'package'))
from render4 import F, tw, RED, GOLD, NAVY, WHITE  # noqa: E402

W, H = 1080, 1920
# Where the clip stands: from the red line to the bottom strip. A vertical clip fills it edge to edge (owner 1 Jan 2027, after a
# package whose picture was a small box in the middle of blur: "kitna bekaar publish hua hai"); a wide one is shown 4:3.
BOX_TOP, BOX_BOTTOM = 440, 1830
WIDE_H = 810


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
    # bottom strip
    d.rectangle((0, H - 90, W, H), fill=NAVY + (220,))
    d.text((W / 2, H - 45), 'newsedition.in', font=F('n7', 36), fill=WHITE, anchor='mm')
    img.save(png)


HOOK_S = 1.6   # how long the hook stands over the clip
CTA_S = 2.5    # the ask at the end
CAP_TOP, CAP_BOTTOM = 1500, 1715  # caption box, over the lower part of the clip


def hook_words(title):
    m = re.search(r'“([^”]{6,})”', title or '')
    return (m.group(1) if m else (title or '')).strip()


def fit(text, size_list, maxw, max_lines, kind='h'):
    for size in size_list:
        font = F(kind, size)
        lines = lines_for(text, font, maxw, max_lines)
        if lines:
            return font, lines, int(size * 1.28)
    font = F(kind, size_list[-1])
    lines = (lines_for(text, font, maxw, 99) or [text])[:max_lines]
    lines[-1] = lines[-1].rstrip('.,') + '…'
    return font, lines, int(size_list[-1] * 1.28)


def hook_png(title, png, words=None, label=None):
    """The first 1.6 s: the words big and gold on a dark veil, the speaker (or a package's label) under them."""
    img = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    d.rectangle((0, 440, W, H - 90), fill=(4, 8, 18, 200))
    speaker = ''
    quoted = not words and '“' in (title or '')
    if words:
        speaker = label or ''
    else:
        words = hook_words(title)
        m = re.match(r'^(.{2,40}?):\s*“', title or '')
        if m:
            speaker = m.group(1).strip()
    font, lines, lh = fit(words, (104, 96, 88, 80, 72, 64), W - 140, 6)
    total = lh * len(lines) + (110 if speaker else 0)
    y = 470 + (H - 90 - 470 - total) // 2
    if quoted:
        d.text((62, y - 150), '“', font=F('h', 150), fill=RED)
    for i, ln in enumerate(lines):
        d.text((70, y + i * lh), ln, font=font, fill=GOLD, stroke_width=3, stroke_fill=(0, 0, 0))
    if speaker:
        fs = F('n9', 52)
        yy = y + lh * len(lines) + 40
        d.rectangle((70, yy, 70 + tw(speaker, fs) + 50, yy + 76), fill=RED + (255,))
        d.text((95, yy + 38), speaker, font=fs, fill=WHITE, anchor='lm')
    img.save(png)


def cta_png(png, ask=None):
    """The ask at the end, under the clip."""
    img = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    d.rounded_rectangle((60, 1590, W - 60, 1810), radius=28, fill=RED + (245,))
    ask = ask or 'आपकी क्या राय है? कमेंट में बताइए'
    font, lines, _ = fit(ask, (56, 50, 44), W - 180, 1, 'n9')
    d.text((W / 2, 1655), lines[0], font=font, fill=WHITE, anchor='mm')
    f = F('n7', 44)
    d.text((W / 2, 1750), 'फॉलो करें News Edition', font=f, fill=GOLD, anchor='mm')
    img.save(png)


def bar_png(png):
    img = Image.new('RGBA', (W, 10), RED + (255,))
    img.save(png)


def caption_pieces(segments, until):
    """Whisper segments cut into pieces of at most ~34 characters, each with a share of its segment's time."""
    out = []
    for seg in segments or []:
        try:
            a, b, text = float(seg['start']), float(seg['end']), ' '.join(str(seg['text']).split())
        except (KeyError, TypeError, ValueError):
            continue
        if not text or b <= a or a >= until:
            continue
        b = min(b, until)
        words, chunks, cur = text.split(), [], ''
        for w in words:
            t = (cur + ' ' + w).strip()
            if cur and len(t) > 34:
                chunks.append(cur)
                cur = w
            else:
                cur = t
        if cur:
            chunks.append(cur)
        total = sum(len(c) for c in chunks) or 1
        t0 = a
        for c in chunks:
            t1 = t0 + (b - a) * len(c) / total
            out.append((round(t0, 2), round(t1, 2), c))
            t0 = t1
    return out[:80]


def caption_png(text, png):
    img = Image.new('RGBA', (W, CAP_BOTTOM - CAP_TOP), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    font, lines, lh = fit(text, (64, 58, 52), W - 160, 2, 'n9')
    hgt = lh * len(lines) + 30
    wid = max(tw(ln, font) for ln in lines) + 60
    y0 = (CAP_BOTTOM - CAP_TOP - hgt) // 2
    d.rounded_rectangle(((W - wid) / 2, y0, (W + wid) / 2, y0 + hgt), radius=18, fill=(0, 0, 0, 175))
    for i, ln in enumerate(lines):
        d.text((W / 2, y0 + 15 + i * lh + lh / 2), ln, font=font, fill=WHITE, anchor='mm', stroke_width=2, stroke_fill=(0, 0, 0))
    img.save(png)


def main():
    args = sys.argv[1:]
    most = 180.0
    caps_path = None
    hook = '--no-hook' not in args
    cta = '--no-cta' not in args
    bar = '--no-bar' not in args
    args = [a for a in args if a not in ('--no-hook', '--no-cta', '--no-bar')]
    opts = {}
    for k in ('--hook', '--label', '--cta', '--cta-seconds'):
        if k in args:
            i = args.index(k)
            opts[k] = args[i + 1]
            del args[i:i + 2]
    if '--max' in args:
        i = args.index('--max')
        most = float(args[i + 1])
        del args[i:i + 2]
    if '--captions' in args:
        i = args.index('--captions')
        caps_path = args[i + 1]
        del args[i:i + 2]
    if len(args) != 3:
        raise SystemExit(__doc__)
    clip, title, out = args
    w, h, dur, has_audio = probe(clip)
    if dur < 3:
        raise SystemExit(f'clip too short ({dur:.1f} s)')
    box = BOX_BOTTOM - BOX_TOP
    fw, fh = W, box if w / h < 0.9 else min(box, max(WIDE_H, int(W * h / w)))
    fw, fh = fw // 2 * 2, fh // 2 * 2
    # A wide clip stands above the captions; a vertical one is cut mostly at the bottom.
    fx, fy = 0, BOX_TOP if fh == box else BOX_TOP + max(0, (CAP_TOP - BOX_TOP - fh) // 2)
    base = os.path.splitext(out)[0]
    pngs = []

    def png(name):
        p = f'{base}-{name}.png'
        pngs.append(p)
        return p

    overlay(title, (fx, fy, fx + fw, fy + fh), png('overlay'))
    t = min(dur, most)
    ask_s = min(t, float(opts.get('--cta-seconds', CTA_S)))  # a part made for the ask shows it longer
    segments = []
    if caps_path and os.path.exists(caps_path):
        try:
            with open(caps_path, encoding='utf-8') as fh_:
                segments = json.load(fh_)
        except (OSError, ValueError):
            segments = []
    pieces = [(max(a, HOOK_S if hook else 0), b, x) for a, b, x in caption_pieces(segments, t - (ask_s if cta else 0)) if b > (HOOK_S if hook else 0) + 0.3]
    # inputs: 0 clip, 1 overlay, then hook, cta, bar, captions (each a still image)
    inputs = ['-t', f'{t:.2f}', '-i', clip, '-i', pngs[0]]
    chain = (
        f'[0:v]scale={W}:{H}:force_original_aspect_ratio=increase,crop={W}:{H},boxblur=30:2,eq=brightness=-0.22[bg];'
        f'[0:v]scale={fw}:{fh}:force_original_aspect_ratio=increase,crop={fw}:{fh}:(iw-ow)/2:(ih-oh)*0.2,setsar=1[fg];[bg][fg]overlay={fx}:{fy}[v0];[v0][1:v]overlay=0:0[v1]'
    )
    n, last = 2, 'v1'
    for i, (a, b, text) in enumerate(pieces):
        caption_png(text, png(f'cap{i}'))
        inputs += ['-i', pngs[-1]]
        chain += f';[{last}][{n}:v]overlay=0:{CAP_TOP}:enable=\'gte(t,{a})*lt(t,{b})\'[c{i}]'  # never two at once: between() shows both on the frame where one follows the other
        last, n = f'c{i}', n + 1
    if hook and t > HOOK_S + 3:
        hook_png(title, png('hook'), opts.get('--hook'), opts.get('--label'))
        inputs += ['-i', pngs[-1]]
        chain += f";[{last}][{n}:v]overlay=0:0:enable='lt(t,{HOOK_S})'[hk]"
        last, n = 'hk', n + 1
    if cta and (t > CTA_S + 4 or '--cta-seconds' in opts):
        # "आप सहमत हैं?" only where somebody said something; a fire or a crowd is nothing to agree with (quality desk, 1 Jan 2027).
        cta_png(png('cta'), opts.get('--cta') or ('आप सहमत हैं? कमेंट में बताइए' if '“' in title else None))
        inputs += ['-i', pngs[-1]]
        chain += f";[{last}][{n}:v]overlay=0:0:enable='gte(t,{t - ask_s:.2f})'[ct]"
        last, n = 'ct', n + 1
    if bar:
        bar_png(png('bar'))
        inputs += ['-loop', '1', '-t', f'{t:.2f}', '-i', pngs[-1]]
        chain += f";[{last}][{n}:v]overlay=x='-W+W*t/{t:.2f}':y={H - 100}:eval=frame,format=yuv420p[v]"
        n += 1
    else:
        chain += f';[{last}]format=yuv420p[v]'
    cmd = ['ffmpeg', '-y', '-v', 'error'] + inputs
    if not has_audio:  # Instagram and Facebook want a sound track: add silence
        cmd += ['-f', 'lavfi', '-t', f'{t:.2f}', '-i', 'anullsrc=r=44100:cl=stereo']
    cmd += ['-filter_complex', chain, '-map', '[v]', '-map', '0:a:0' if has_audio else f'{n}:a', '-c:a', 'aac', '-b:a', '128k', '-ar', '44100']
    # X takes videos of at most 140 s and (through the site) 25 MB: up to 140 s the picture's bit rate keeps the file near 23 MB.
    kbps = 4000 if t > 140 else max(900, min(4000, int(23 * 8 * 1024 / t) - 160))
    cmd += ['-c:v', 'libx264', '-preset', 'medium', '-crf', '22', '-maxrate', f'{kbps}k', '-bufsize', f'{kbps * 2}k', '-r', '30', '-t', f'{t:.2f}', '-movflags', '+faststart', out]
    subprocess.check_call(cmd)
    for p in pngs:
        os.remove(p)
    print(json.dumps({'out': out, 'seconds': round(t, 1), 'source': f'{w}x{h}', 'cut': dur > most, 'captions': len(pieces), 'hook': hook and t > HOOK_S + 3}))


if __name__ == '__main__':
    main()
