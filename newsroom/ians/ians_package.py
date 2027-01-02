#!/usr/bin/env python3
"""An IANS news package (30 Dec 2026 growth plan, owner "haan krdo"): two to four IANS clips one after another as one vertical
NewsEdition short of at most about 58 seconds, made only of the clips and NewsEdition graphics (no voice-over, no new claims).

  ians_package.py plan.json out.mp4

plan.json: {"kind": "pair" | "roundup" | "top", "hook": "...", "outro": "...",
            "clips": [{"file": "a.mp4", "headline": "...", "captions": "a-captions.json"}]}

Each clip is framed by ians_reel.py with its own headline band and captions. The first opens on the package's hook question
(with the label "आमने-सामने" or "आज UP में क्या हुआ"), the last ends on the package's closing question and "फॉलो करें".
A roundup numbers its clips (1/4, 2/4 …) in the headline band. No agency credit on screen (owner 30 Dec 2026).

Walking anchor (owner 31 Dec 2026): plan "anchor_before" / "anchor_after" are finished 1080x1920 anchor parts (ians/anchor.mjs)
put before and after the clips; the clips then share what is left of the time. A public-reaction clip has its own headline.
Sign-off (owner 31 Dec 2026): plan "signoff_voice" is an MP3 the same voice says at the end while pictures of the last clip keep
running, silent, with the closing question on them. It starts after the last speaker has finished (1 Jan 2027: it used to be laid
over the last clip's closing seconds, and the quality check stopped a package whose last statement it covered).
Voice-over (owner 31 Dec 2026, no anchor): plan "intro_voice" (with "intro_text") is read over the first clip's own pictures
(from its middle, its sound turned down) before the clip plays, with the package's hook card and label; a clip's "voice" (with
"voice_text") is read the same way over that clip's pictures just before it. The narration shows as a Hindi caption.
Opening (2 Jan 2027): plan "opening" ([{"clip": 1, "text": "...", "from": 0.5}], ians/opening.mjs) says whose clip is shown from which
part of the intro on, so a speaker is named over their own picture; "neutral": several people are named there, so the picture is blurred.
"""
import json
import os
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
TOTAL_MAX = 58.0
TOTAL_MAX_VO = 75.0  # with narration the package may run longer, so the bytes are not cut short
LABEL = {'pair': 'आमने-सामने', 'roundup': 'आज UP में क्या हुआ', 'top': 'बड़ी खबरें'}
NUMBERED = ('roundup', 'top')  # clips shown as 1/3, 2/3, ...
VO_START = 0.3  # the narrator's first word in a part


def seconds(path):
    out = subprocess.check_output(['ffprobe', '-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', path])
    return float(out.decode().strip() or 0)


def size(path):
    out = subprocess.check_output(['ffprobe', '-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height', '-of', 'csv=p=0:s=x', path]).decode()
    w, h = out.strip().splitlines()[0].split('x')[:2]
    return int(w), int(h)


def has_sound(path):
    return bool(subprocess.check_output(['ffprobe', '-v', 'error', '-select_streams', 'a', '-show_entries', 'stream=index', '-of', 'csv=p=0', path]).strip())


def joined(stretches, out):
    """One picture from several clips: stretches = [(clip, seconds, blurred)], each from the middle of its clip, brought to the first one's size.
    A clip of another shape is shown whole over its own blurred picture, so nobody is cut out of it."""
    w, h = size(stretches[0][0])
    w, h = w // 2 * 2, h // 2 * 2
    inputs, chain = [], ''
    for i, (clip, secs, blurred) in enumerate(stretches):
        dur = seconds(clip)
        start = max(0.0, min(dur * 0.45, dur - secs))
        inputs += (['-stream_loop', '-1'] if dur < secs else []) + ['-ss', f'{start:.2f}', '-t', f'{secs:.3f}', '-i', clip]
        cw, ch = size(clip)
        if abs(cw / ch - w / h) < 0.03:
            look = f'[{i}:v]scale={w}:{h}'
        else:
            look = (f'[{i}:v]split[b{i}][f{i}];[b{i}]scale={w}:{h}:force_original_aspect_ratio=increase,crop={w}:{h},boxblur=30:3,eq=brightness=-0.2[bb{i}];'
                    f'[f{i}]scale={w}:{h}:force_original_aspect_ratio=decrease[ff{i}];[bb{i}][ff{i}]overlay=(W-w)/2:(H-h)/2')
        if blurred:
            look += f',boxblur={max(8, w // 18)}:3'
        chain += f'{look},fps=30,setsar=1,format=yuv420p[v{i}];'
        sound = f'[{i}:a]aresample=44100,aformat=channel_layouts=stereo,apad' if has_sound(clip) else 'anullsrc=r=44100:cl=stereo'
        chain += f'{sound},atrim=0:{secs:.3f},asetpts=PTS-STARTPTS[a{i}];'
    chain += ''.join(f'[v{i}][a{i}]' for i in range(len(stretches))) + f'concat=n={len(stretches)}:v=1:a=1[v][a]'
    subprocess.check_call(['ffmpeg', '-y', '-v', 'error'] + inputs + ['-filter_complex', chain, '-map', '[v]', '-map', '[a]',
                           '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '18', '-c:a', 'aac', '-ar', '44100', out])


def opening_stretches(opening, clips, vlen, seg):
    """The plan's opening in seconds: [(file, start, end, text, blurred)]. The voice starts after VO_START."""
    at = [0.0] + [VO_START + float(o['from']) * vlen for o in opening[1:]] + [seg]
    return [(clips[int(o['clip'])]['file'], round(at[i], 3), round(at[i + 1], 3), o.get('text', ''), bool(o.get('neutral'))) for i, o in enumerate(opening)]


def vo_part(clip, voice, text, headline, out, hook=None, label=None, ask=None, opening=None, clips=None):
    """A narrated part: a stretch of the clip's own pictures (from its middle, its sound low) with the narrator's line on top.
    `ask`: the sign-off: no sound of the clip, and the closing question on screen for the whole part."""
    vlen = seconds(voice)
    seg = max(4.8 if hook else 3.2, vlen + 0.6)
    dur = seconds(clip)
    several = opening_stretches(opening, clips, vlen, seg) if opening and (len(opening) > 1 or opening[0].get('neutral')) else None
    again = ['-stream_loop', '-1'] if ask and dur < seg else []  # a short last clip runs twice rather than cut the sign-off
    seg = seg if again or several else min(seg, dur)
    start = max(0.0, min(dur * 0.45, dur - seg))
    base = os.path.splitext(out)[0]
    cut = f'{base}-src.mp4'
    if several:
        joined([(f, b - a, n) for f, a, b, _, n in several], cut)
        said = [{'start': max(VO_START, a), 'end': b, 'text': t} for _, a, b, t, _ in several if t]
    else:
        subprocess.check_call(['ffmpeg', '-y', '-v', 'error'] + again + ['-ss', f'{start:.2f}', '-t', f'{seg:.2f}', '-i', clip,
                               '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '18', '-c:a', 'aac', '-ar', '44100', cut])
        said = [{'start': VO_START, 'end': round(seg, 2), 'text': text}] if text else []
    caps = f'{base}-caps.json'
    with open(caps, 'w', encoding='utf-8') as fh:
        json.dump(said, fh, ensure_ascii=False)
    framed = f'{base}-framed.mp4'
    cmd = [sys.executable, os.path.join(HERE, 'ians_reel.py'), cut, headline, framed, '--max', f'{seg:.2f}', '--no-bar', '--captions', caps]
    cmd += ['--cta', ask, '--cta-seconds', f'{seg:.2f}'] if ask else ['--no-cta']
    cmd += ['--hook', hook, '--label', label or ''] if hook else ['--no-hook']
    subprocess.check_call(cmd)
    ms = int(VO_START * 1000)
    subprocess.check_call(['ffmpeg', '-y', '-v', 'error', '-i', framed, '-i', voice, '-filter_complex',
                           f'[0:a]volume={0 if ask else 0.15}[a0];[1:a]aresample=44100,aformat=channel_layouts=stereo,adelay={ms}|{ms},volume=1.6[vo];'
                           f'[a0][vo]amix=inputs=2:duration=first:normalize=0[a]',
                           '-map', '0:v', '-map', '[a]', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '128k', '-ar', '44100', out])
    for p in (cut, caps, framed):
        os.remove(p)
    return out


def main():
    if len(sys.argv) != 3:
        raise SystemExit(__doc__)
    plan_path, out = sys.argv[1:]
    with open(plan_path, encoding='utf-8') as fh:
        plan = json.load(fh)
    clips = plan['clips']
    kind = plan.get('kind', 'pair')
    if not 2 <= len(clips) <= 4:
        raise SystemExit('a package takes 2 to 4 clips')
    lens = [seconds(c['file']) for c in clips]
    before = [p for p in plan.get('anchor_before', []) if os.path.exists(p)]
    after = [p for p in plan.get('anchor_after', []) if os.path.exists(p)]
    base = os.path.splitext(out)[0]
    narrated = []  # (clip index, part file) for the narrator's lines, made first so the clips can share what is left
    intro_voice = plan.get('intro_voice') or ''
    if intro_voice and os.path.exists(intro_voice):
        opening = [o for o in plan.get('opening') or [] if 0 <= int(o.get('clip', -1)) < len(clips)]
        first = clips[int(opening[0]['clip'])]['file'] if opening else clips[0]['file']
        try:
            narrated.append((0, vo_part(first, intro_voice, plan.get('intro_text', ''), plan['hook'], f'{base}-vo0.mp4',
                                        hook=plan['hook'], label=LABEL.get(kind, ''), opening=opening, clips=clips)))
        except (subprocess.CalledProcessError, OSError, ValueError) as e:
            print(f'intro voice-over left out: {e}', file=sys.stderr)
    for i, c in enumerate(clips):
        v = c.get('voice') or ''
        if i == 0 or not v or not os.path.exists(v):
            continue
        head = c['headline'] if kind not in NUMBERED else f'{i + 1}/{len(clips)}  {c["headline"]}'
        try:
            narrated.append((i, vo_part(c['file'], v, c.get('voice_text', ''), head, f'{base}-vo{i}.mp4')))
        except (subprocess.CalledProcessError, OSError, ValueError) as e:
            print(f'voice-over line {i} left out: {e}', file=sys.stderr)
    # The sign-off, after everything else; without it the last clip carries the closing question itself.
    bye = ''
    voice = plan.get('signoff_voice') or ''
    if voice and os.path.exists(voice):
        last = clips[-1]['headline'] if kind not in NUMBERED else f'{len(clips)}/{len(clips)}  {clips[-1]["headline"]}'
        try:
            bye = vo_part(clips[-1]['file'], voice, '', last, f'{base}-bye.mp4', ask=plan['outro'])
        except (subprocess.CalledProcessError, OSError, ValueError) as e:
            print(f'sign-off left out: {e}', file=sys.stderr)
    vo_files = dict(narrated)
    anchor_len = sum(seconds(p) for p in before + after) + sum(seconds(p) for p in vo_files.values())
    budget = max(30.0, (TOTAL_MAX_VO if vo_files else TOTAL_MAX) - anchor_len)
    each = budget / len(clips)
    # Short clips give their unused time to the longer ones.
    spare = sum(max(0.0, each - l) for l in lens)
    longer = [l for l in lens if l > each]
    extra = spare / len(longer) if longer else 0
    parts = []
    for i, (c, l) in enumerate(zip(clips, lens)):
        most = min(l, each + extra if l > each else l)
        head = c['headline']
        if kind in NUMBERED:
            head = f'{i + 1}/{len(clips)}  {head}'
        part = f'{base}-part{i}.mp4'
        cmd = [sys.executable, os.path.join(HERE, 'ians_reel.py'), c['file'], head, part, '--max', f'{most:.2f}', '--no-bar']
        if c.get('captions'):
            cmd += ['--captions', c['captions']]
        if i == 0 and 0 not in vo_files:
            cmd += ['--hook', plan['hook'], '--label', LABEL.get(kind, '')]
        else:
            cmd += ['--no-hook']
        if i == len(clips) - 1 and not bye:
            cmd += ['--cta', plan['outro']]
        else:
            cmd += ['--no-cta']
        subprocess.check_call(cmd)
        if i in vo_files:
            parts.append(vo_files[i])
        parts.append(part)
    if bye:
        parts.append(bye)
    order = before + [p for p in parts if p != bye] + after + ([bye] if bye else [])
    # Joined in one pass (every part brought to 1080x1920, 30 fps, 44.1 kHz stereo), so the joins are clean and the file
    # stays near 23 MB for X.
    total = sum(seconds(p) for p in order)
    kbps = max(900, min(4000, int(23 * 8 * 1024 / max(total, 1)) - 160))
    inputs, chain = [], ''
    for i, p in enumerate(order):
        inputs += ['-i', p]
        chain += (f'[{i}:v]scale=1080:1920:force_original_aspect_ratio=decrease,pad=1080:1920:(ow-iw)/2:(oh-ih)/2,fps=30,setsar=1,format=yuv420p[v{i}];'
                  f'[{i}:a]aresample=44100,aformat=channel_layouts=stereo[a{i}];')
    chain += ''.join(f'[v{i}][a{i}]' for i in range(len(order))) + f'concat=n={len(order)}:v=1:a=1[v][a]'
    subprocess.check_call(['ffmpeg', '-y', '-v', 'error'] + inputs + ['-filter_complex', chain, '-map', '[v]', '-map', '[a]',
                           '-c:v', 'libx264', '-preset', 'medium', '-crf', '22', '-maxrate', f'{kbps}k', '-bufsize', f'{kbps * 2}k',
                           '-r', '30', '-c:a', 'aac', '-b:a', '128k', '-ar', '44100', '-movflags', '+faststart', out])
    # Which clip is on screen when (ians/spoiled.mjs); the opening may show several, so it is left out.
    shown, at = [], 0.0
    for p in order:
        end = at + seconds(p)
        i = len(clips) - 1 if p == bye else next((n for n in range(len(clips)) if p == f'{base}-part{n}.mp4' or (n and p == vo_files.get(n))), None)
        if i is not None:
            shown.append({'clip': i, 'start': round(at, 2), 'end': round(end, 2)})
        at = end
    with open(f'{base}-shown.json', 'w', encoding='utf-8') as fh:
        json.dump(shown, fh)
    for p in parts:
        os.remove(p)
    print(json.dumps({'out': out, 'seconds': round(seconds(out), 1), 'clips': len(clips), 'signoff': bool(bye), 'anchor_parts': len(before + after)}))


if __name__ == '__main__':
    main()
