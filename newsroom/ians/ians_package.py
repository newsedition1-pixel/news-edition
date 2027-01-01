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


def seconds(path):
    out = subprocess.check_output(['ffprobe', '-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', path])
    return float(out.decode().strip() or 0)


def vo_part(clip, voice, text, headline, out, hook=None, label=None, ask=None):
    """A narrated part: a stretch of the clip's own pictures (from its middle, its sound low) with the narrator's line on top.
    `ask`: the sign-off: no sound of the clip, and the closing question on screen for the whole part."""
    vlen = seconds(voice)
    seg = max(4.8 if hook else 3.2, vlen + 0.6)
    dur = seconds(clip)
    again = ['-stream_loop', '-1'] if ask and dur < seg else []  # a short last clip runs twice rather than cut the sign-off
    seg = seg if again else min(seg, dur)
    start = max(0.0, min(dur * 0.45, dur - seg))
    base = os.path.splitext(out)[0]
    cut = f'{base}-src.mp4'
    subprocess.check_call(['ffmpeg', '-y', '-v', 'error'] + again + ['-ss', f'{start:.2f}', '-t', f'{seg:.2f}', '-i', clip,
                           '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '18', '-c:a', 'aac', '-ar', '44100', cut])
    caps = f'{base}-caps.json'
    with open(caps, 'w', encoding='utf-8') as fh:
        json.dump([{'start': 0.3, 'end': round(seg, 2), 'text': text}] if text else [], fh, ensure_ascii=False)
    framed = f'{base}-framed.mp4'
    cmd = [sys.executable, os.path.join(HERE, 'ians_reel.py'), cut, headline, framed, '--max', f'{seg:.2f}', '--no-bar', '--captions', caps]
    cmd += ['--cta', ask, '--cta-seconds', f'{seg:.2f}'] if ask else ['--no-cta']
    cmd += ['--hook', hook, '--label', label or ''] if hook else ['--no-hook']
    subprocess.check_call(cmd)
    ms = 300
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
        try:
            narrated.append((0, vo_part(clips[0]['file'], intro_voice, plan.get('intro_text', ''), plan['hook'], f'{base}-vo0.mp4',
                                        hook=plan['hook'], label=LABEL.get(kind, ''))))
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
    for p in parts:
        os.remove(p)
    print(json.dumps({'out': out, 'seconds': round(seconds(out), 1), 'clips': len(clips), 'signoff': bool(bye), 'anchor_parts': len(before + after)}))


if __name__ == '__main__':
    main()
