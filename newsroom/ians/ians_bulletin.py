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
import os
import re
import subprocess
import sys

from PIL import Image, ImageDraw

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, '..', 'package'))
from render4 import F, tw, RED, GOLD, NAVY, NAVY2, WHITE  # noqa: E402

W, H = 1920, 1080
FPS = 30
MONTHS = ['जनवरी', 'फ़रवरी', 'मार्च', 'अप्रैल', 'मई', 'जून', 'जुलाई', 'अगस्त', 'सितंबर', 'अक्टूबर', 'नवंबर', 'दिसंबर']
BYTE_MIN, BYTE_MAX = 8.0, 25.0
LOUD = 'loudnorm=I=-16:TP=-1.5:LRA=11'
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
CW, CH = 540, 960
CX, CY = W - 110 - CW, 60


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

def part_card(png, dur, out, music=None, whoosh=None, band=None, fade=0.3):
    """A designed card held for dur seconds, music low (and a whoosh), fading in and out."""
    cmd = ['-loop', '1', '-t', f'{dur:.2f}', '-i', png] + music_input(music, dur)
    k = 2
    if band:
        cmd += ['-loop', '1', '-t', f'{dur:.2f}', '-i', band]
        vf = "[0:v]scale=1920:1080,setsar=1[bg];[bg][2:v]overlay=x='min(0,-W+t*W*1.6)':y=720"
        k = 3
    else:
        vf = '[0:v]scale=1920:1080,setsar=1'
    vf += f',fps={FPS},format=yuv420p,fade=t=in:d={fade},fade=t=out:st={max(0, dur - fade):.2f}:d={fade}[v]'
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


def part_pictures(clip, cuts, png, voice, out, clip_level=0.07):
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
    stories = [s for s in plan['stories'] if os.path.exists(s.get('file', '')) and s.get('voice') and os.path.exists(s['voice'])]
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

    # 1. Opening titles.
    band = png('band')
    band_png(band)
    tp = png('title')
    title_png(tp, day)
    add(part_card(tp, 6.0, f'{base}-p00-title.mp4', music=music, whoosh=whoosh, band=band, fade=0.4), 'शुरुआत')

    # 2. Welcome and headlines rundown.
    iv = plan.get('intro_voice') or ''
    if iv and os.path.exists(iv):
        wp = png('welcome')
        welcome_png(wp, day, plan.get('intro_text', ''))
        add(part_voice_over_card(wp, iv, f'{base}-p01-welcome.mp4', music=music))
    in_plan = {id(s): s for s in stories}
    run_items = [r for r in plan.get('rundown', []) if r.get('voice') and os.path.exists(r['voice'])
                 and 0 <= r.get('story', -1) < len(plan['stories']) and id(plan['stories'][r['story']]) in in_plan]
    n_all = len(stories)

    def is_up(f):
        w, h, _, _ = probe(f)
        return upright(w, h)

    for k, r in enumerate(run_items):
        s = plan['stories'][r['story']]
        dur = seconds(s['file'])
        rp = png(f'rundown{k}')
        if is_up(s['file']):
            stage_png(rp, label, f'आज की बड़ी खबरें  {k + 1}/{len(run_items)}', r.get('text') or s['headline'], sub=s.get('place', ''))
        else:
            rundown_png(rp, label, k, len(run_items), r.get('text') or s['headline'])
        need = seconds(r['voice']) + 0.9
        add(part_pictures(s['file'], [(max(0.0, min(dur * 0.5, dur - need)), need)], rp, r['voice'], f'{base}-p02-run{k}.mp4',
                          clip_level=0.05), 'आज की बड़ी खबरें' if k == 0 else None)

    # 3. The stories.
    for i, s in enumerate(stories):
        clip = s['file']
        dur = seconds(clip)
        up = is_up(clip)
        speaker = (s.get('speaker') or '').strip()
        who = f'{speaker}, {s["post"]}' if speaker and s.get('post') else speaker
        cp = png(f'card{i}')
        story_card_png(cp, day, i, s['headline'])
        add(part_card(cp, 2.6, f'{base}-p1{i:02d}a-card.mp4', music=music, whoosh=whoosh), s['headline'])
        b0, b1 = pick_byte(clip, dur)
        need = seconds(s['voice']) + 0.9
        sp = png(f'strap{i}')
        if up:
            stage_png(sp, label, s.get('place') or f'खबर {i + 1}/{n_all}', s['headline'], sub=who)
        else:
            strap_png(sp, label, s['headline'])
        add(part_pictures(clip, pick_cuts(dur, need, avoid=(b0, b1)), sp, s['voice'], f'{base}-p1{i:02d}b-vo.mp4'))
        bp = png(f'bug{i}')
        bug_png(bp, label)
        if not speaker:
            # No one speaks (pictures only): a few seconds of the place's own sound, no name strap.
            n0 = max(0.0, min(dur * 0.6, dur - 7.0))
            np_ = png(f'nat{i}')
            if up:
                stage_png(np_, label, s.get('place') or '', s['headline'])
            else:
                bug_png(np_, label)
            add(part_byte(clip, n0, min(dur, n0 + 7.0), np_, f'{base}-p1{i:02d}c-nat.mp4'))
        elif b1 - b0 >= 4.0:
            npng = png(f'name{i}')
            if up:
                stage_png(npng, label, s.get('post') or '', speaker, quote=s.get('quote', ''), sub='' if s.get('quote') else s['headline'])
            else:
                name_png(npng, label, speaker, s.get('post', ''))
            add(part_byte(clip, b0, b1, npng, f'{base}-p1{i:02d}c-byte.mp4', bug_png_path=bp))

    # 4. Closing card, music only.
    cl = png('closing')
    closing_png(cl, day, plan.get('outro') or 'आपके लिए आज की सबसे बड़ी खबर कौन सी है?')
    add(part_card(cl, 7.0, f'{base}-p99-close.mp4', music=music, fade=0.5), 'आपकी राय')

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
