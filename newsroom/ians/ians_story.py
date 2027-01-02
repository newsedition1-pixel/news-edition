#!/usr/bin/env python3
"""One story as a NewsEdition news package (Haryana packages, owner 31 Dec 2026: "Daily 2 Haryana k news package add krdo"):
the narrator tells it over the story's own pictures, the person concerned speaks in their own voice in the middle.

  ians_story.py story.json out.mp4

story.json: {"hook": "...", "label": "हरियाणा", "headline": "...", "outro": "question", "clip": "a.mp4",
             "parts": [{"kind": "vo", "voice": "a.mp3", "text": "...", "pictures": [[start, end], ...], "clip": "b.mp4"?,
                        "card": [{"label": "...", "value": "904 करोड़"}]?},
                       {"kind": "byte", "start": 41.5, "end": 58.8, "headline": "...", "captions": [{"start", "end", "text"}],
                        "crop": [x, y, w, h]?, "clip": "b.mp4"?}],
             "signoff_voice": "s.mp3"?, "blur": true?}

An IANS package often already carries the agency's own narrator, so the clip's sound is off under our narrator and on only while
the person speaks. Pictures are ranges of the clip in seconds, joined and repeated until the line is over. "crop" is in shares of
the picture (0-1). The narrator's text and the speaker's words show as Hindi captions (ians_reel.py). A quiet news bed runs under
the narrator only. "card": figures shown big while the narrator says them (ians_numbers.py). "blur": a crime story, so every face in
the pictures and everybody behind a speaker is made unrecognisable (ians_blur.py); without that the story is not made. No agency credit on screen (owner 30 Dec 2026). At most 90 seconds.
"""
import json
import os
import re
import subprocess
import sys
from concurrent.futures import ThreadPoolExecutor

HERE = os.path.dirname(os.path.abspath(__file__))
TOTAL_MAX = 90.0
GAP = 0.25  # breath before and after a narrator's line
FF = ['ffmpeg', '-y', '-v', 'error']
ENC = ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '17', '-pix_fmt', 'yuv420p', '-r', '30', '-c:a', 'aac', '-b:a', '192k', '-ar', '44100', '-ac', '2']


def seconds(path):
    out = subprocess.check_output(['ffprobe', '-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', path])
    return float(out.decode().strip() or 0)


def fill(pictures, need, dur):
    """The picture ranges that cover `need` seconds: in order, cut at the end, repeated when they are too short."""
    good = []
    for r in pictures or []:
        a, b = max(0.0, float(r[0])), min(dur, float(r[1]))
        if b - a >= 0.8:
            good.append((a, b))
    if not good:
        good = [(0.0, dur)]
    out, left, i = [], need, 0
    while left > 0.02:
        a, b = good[i % len(good)]
        n = min(b - a, left)
        if n < 0.7 and out:  # no flash of a shot: the one before runs on instead
            pa, pb = out[-1]
            if pb + n <= dur:
                out[-1] = (pa, pb + n)
                break
        out.append((a, a + n))
        left -= n
        i += 1
    return out


def phrases(text, start, end, most=27):
    """The narrator's line as caption pieces that end where the sentence breathes (। , ?), each short enough for one line. The comma
    inside a number is no break (2 Jan 2027: "1,480 करोड़" stood on the screen as "480 करोड़" and the quality check stopped the package)."""
    out = []
    for clause in re.findall(r'(?:[^।,?!]|(?<=[0-9०-९]),(?=[0-9०-९]))+[।,?!]*', text or ''):
        words = clause.split()
        if not words:
            continue
        size = len(' '.join(words))
        rows = -(-size // most)
        want, cur = size / rows, ''
        for w in words:
            t = (cur + ' ' + w).strip()
            if cur and (len(t) > most or (len(cur) >= want - 2 and len(t) > want + 2)):
                out.append(cur)
                cur = w
            else:
                cur = t
        out.append(cur)
    total = sum(len(c) + (4 if c[-1] in '।?!' else 2 if c[-1] == ',' else 0) for c in out) or 1
    at, caps = start, []
    for c in out:
        n = (end - start) * (len(c) + (4 if c[-1] in '।?!' else 2 if c[-1] == ',' else 0)) / total
        caps.append({'start': round(at, 2), 'end': round(at + n, 2), 'text': c})
        at += n
    return caps


def vo_source(clip, ranges, voice, total, out):
    """The pictures without their own sound, with the narrator's line on top."""
    inputs, chain = [], ''
    for i, (a, b) in enumerate(ranges):
        inputs += ['-ss', f'{a:.2f}', '-t', f'{b - a:.2f}', '-i', clip]
        chain += f'[{i}:v]fps=30,setsar=1,setpts=PTS-STARTPTS[v{i}];'
    n = len(ranges)
    chain += ''.join(f'[v{i}]' for i in range(n)) + f'concat=n={n}:v=1:a=0[v];'
    ms = int(GAP * 1000)
    chain += f'[{n}:a]aresample=44100,aformat=channel_layouts=stereo,adelay={ms}|{ms},volume=1.6,apad[a]'
    subprocess.check_call(FF + inputs + ['-i', voice, '-filter_complex', chain, '-map', '[v]', '-map', '[a]', '-t', f'{total:.2f}'] + ENC + [out])


def byte_source(clip, a, b, crop, out):
    vf = 'setsar=1'
    if crop:
        x, y, w, h = crop
        vf = f'crop=trunc(iw*{w}/2)*2:trunc(ih*{h}/2)*2:iw*{x}:ih*{y},setsar=1'
    subprocess.check_call(FF + ['-ss', f'{a:.2f}', '-t', f'{b - a:.2f}', '-i', clip, '-vf', vf, '-af', 'loudnorm=I=-16:TP=-1.5:LRA=11'] + ENC + [out])


def frame(src, headline, captions, out, base, extra):
    caps = f'{base}-caps.json'
    with open(caps, 'w', encoding='utf-8') as fh:
        json.dump(captions, fh, ensure_ascii=False)
    subprocess.check_call([sys.executable, os.path.join(HERE, 'ians_reel.py'), src, headline, out, '--max', f'{seconds(src):.2f}',
                           '--no-bar', '--captions', caps] + extra)
    os.remove(caps)


def bed(marks, total, out):
    """A soft pulse under the narrator (made in code, no samples), silent while a person speaks."""
    import wave
    import numpy as np
    sr = 44100
    n = int(sr * total)
    t = np.arange(n) / sr
    y = np.zeros(n)
    for k, ch in enumerate([[50, 57, 62], [46, 53, 58], [53, 57, 60], [48, 55, 60]] * (int(total / 16) + 1)):
        i0 = int(k * 4 * sr)
        if i0 >= n:
            break
        m = min(4 * sr, n - i0)
        tt = t[:m]
        env = np.minimum(1, tt / 0.5) * np.minimum(1, (4 - tt) / 0.4)
        y[i0:i0 + m] += 0.10 * env * sum(np.sin(2 * np.pi * 440 * 2 ** ((f - 69) / 12) * tt) for f in ch)
        for j in range(8):
            b0 = i0 + int(j * 0.5 * sr)
            bn = min(int(0.3 * sr), n - b0)
            if bn <= 0:
                break
            tb = t[:bn]
            y[b0:b0 + bn] += 0.28 * np.sin(2 * np.pi * 440 * 2 ** ((ch[0] - 12 - 69) / 12) * tb) * np.exp(-tb * 9)
    level = np.zeros(n)
    for a, b in marks:
        level[int(a * sr):int(b * sr)] = 1.0
    win = int(0.3 * sr)
    level = np.convolve(level, np.ones(win) / win, 'same')
    y = y / (np.max(np.abs(y)) + 1e-9) * 0.09 * level
    fade = min(n, sr)
    y[-fade:] *= np.linspace(1, 0, fade)
    with wave.open(out, 'wb') as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(sr)
        w.writeframes((y * 32767).astype(np.int16).tobytes())


def main():
    if len(sys.argv) != 3:
        raise SystemExit(__doc__)
    plan_path, out = sys.argv[1:]
    with open(plan_path, encoding='utf-8') as fh:
        plan = json.load(fh)
    parts = plan['parts']
    if not parts or parts[0]['kind'] != 'vo' or not any(p['kind'] == 'vo' for p in parts):
        raise SystemExit('a story starts with the narrator')
    base = os.path.splitext(out)[0]
    signoff = plan.get('signoff_voice') or ''
    last = len(parts) - 1

    def make(i):
        p = parts[i]
        clip = p.get('clip') or plan['clip']
        src, framed = f'{base}-s{i}-src.mp4', f'{base}-s{i}.mp4'
        extra = ['--hook', plan['hook'], '--label', plan.get('label', '')] if i == 0 else ['--no-hook']
        extra += ['--cta', plan['outro']] if i == last else ['--no-cta']
        head = p.get('headline') or plan['headline']
        if p['kind'] == 'byte':
            byte_source(clip, float(p['start']), float(p['end']), p.get('crop'), src)
            caps = [c for seg in p.get('captions') or [] for c in phrases(seg['text'], float(seg['start']), float(seg['end']))]
        else:
            voice = seconds(p['voice'])
            need = voice + 2 * GAP
            if i == last:  # room for the sign-off voice (or for the closing question) after the line
                need += seconds(signoff) + 0.3 if signoff and os.path.exists(signoff) else 1.5
            need = max(need, 4.8 if i == 0 else 3.2)
            vo_source(clip, fill(p.get('pictures'), need, seconds(clip)), p['voice'], need, src)
            caps = phrases(p.get('text', ''), GAP, GAP + voice)
        if plan.get('blur'):
            soft = f'{base}-s{i}-soft.mp4'
            subprocess.check_call([sys.executable, os.path.join(HERE, 'ians_blur.py'), src, soft] + (['--speaker'] if p['kind'] == 'byte' else []))
            os.replace(soft, src)
        frame(src, head, caps, framed, f'{base}-s{i}', extra)
        os.remove(src)
        if p.get('card') and p['kind'] == 'vo':
            from ians_numbers import card_over
            carded = f'{base}-s{i}-card.mp4'
            print(json.dumps({'card': card_over(framed, p['card'], caps, carded, seconds(framed), 1.7 if i == 0 else 0.0)}))
            os.replace(carded, framed)
        return framed

    with ThreadPoolExecutor(3) as pool:  # the parts do not depend on each other
        made = list(pool.map(make, range(len(parts))))
    marks, at = [], 0.0
    for p, f in zip(parts, made):
        n = seconds(f)
        if p['kind'] == 'vo':
            marks.append((at, at + n))
        at += n
    total = at
    if total > TOTAL_MAX:
        raise SystemExit(f'story too long ({total:.0f} s)')
    bed_file = f'{base}-bed.wav'
    bed(marks, total, bed_file)
    inputs, chain = [], ''
    for i, p in enumerate(made):
        inputs += ['-i', p]
        chain += f'[{i}:v]fps=30,setsar=1,format=yuv420p[v{i}];[{i}:a]aresample=44100,aformat=channel_layouts=stereo[a{i}];'
    n = len(made)
    chain += ''.join(f'[v{i}][a{i}]' for i in range(n)) + f'concat=n={n}:v=1:a=1[v][sp];'
    inputs += ['-i', bed_file]
    chain += f'[{n}:a]aresample=44100,aformat=channel_layouts=stereo[bd];'
    mix, count = '[sp][bd]', 2
    if signoff and os.path.exists(signoff):
        inputs += ['-i', signoff]
        ms = int(max(0.0, total - seconds(signoff) - 0.3) * 1000)
        chain += f'[{n + 1}:a]aresample=44100,aformat=channel_layouts=stereo,adelay={ms}|{ms},volume=1.6[so];'
        mix, count = mix + '[so]', 3
    chain += f'{mix}amix=inputs={count}:duration=first:normalize=0,alimiter=limit=0.95[a]'
    kbps = max(900, min(4000, int(23 * 8 * 1024 / max(total, 1)) - 160))  # near 23 MB, X takes at most 25
    subprocess.check_call(FF + inputs + ['-filter_complex', chain, '-map', '[v]', '-map', '[a]', '-c:v', 'libx264', '-preset', 'medium', '-crf', '21',
                                         '-maxrate', f'{kbps}k', '-bufsize', f'{kbps * 2}k', '-r', '30', '-c:a', 'aac', '-b:a', '128k', '-ar', '44100',
                                         '-movflags', '+faststart', out])
    for p in made + [bed_file]:
        os.remove(p)
    print(json.dumps({'out': out, 'seconds': round(seconds(out), 1), 'parts': len(made)}))


if __name__ == '__main__':
    main()
