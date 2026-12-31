#!/usr/bin/env python3
"""An IANS news package (30 Dec 2026 growth plan, owner "haan krdo"): two to four IANS clips one after another as one vertical
NewsEdition short of at most about 58 seconds, made only of the clips and NewsEdition graphics (no voice-over, no new claims).

  ians_package.py plan.json out.mp4

plan.json: {"kind": "pair" | "roundup", "hook": "...", "outro": "...",
            "clips": [{"file": "a.mp4", "headline": "...", "captions": "a-captions.json"}]}

Each clip is framed by ians_reel.py with its own headline band and captions. The first opens on the package's hook question
(with the label "आमने-सामने" or "आज UP में क्या हुआ"), the last ends on the package's closing question and "फॉलो करें".
A roundup numbers its clips (1/4, 2/4 …) in the headline band. No agency credit on screen (owner 30 Dec 2026).

Walking anchor (owner 31 Dec 2026): plan "anchor_before" / "anchor_after" are finished 1080x1920 anchor parts (ians/anchor.mjs)
put before and after the clips; the clips then share what is left of the time. A public-reaction clip has its own headline.
Sign-off (owner 31 Dec 2026): plan "signoff_voice" is an MP3 the same voice says over the last seconds of the last clip, with
the clip's own sound turned down under it; the pictures keep running.
"""
import json
import os
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
TOTAL_MAX = 58.0
LABEL = {'pair': 'आमने-सामने', 'roundup': 'आज UP में क्या हुआ'}


def seconds(path):
    out = subprocess.check_output(['ffprobe', '-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', path])
    return float(out.decode().strip() or 0)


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
    anchor_len = sum(seconds(p) for p in before + after)
    budget = max(30.0, TOTAL_MAX - anchor_len)
    each = budget / len(clips)
    # Short clips give their unused time to the longer ones.
    spare = sum(max(0.0, each - l) for l in lens)
    longer = [l for l in lens if l > each]
    extra = spare / len(longer) if longer else 0
    base = os.path.splitext(out)[0]
    parts = []
    for i, (c, l) in enumerate(zip(clips, lens)):
        most = min(l, each + extra if l > each else l)
        head = c['headline']
        if kind == 'roundup':
            head = f'{i + 1}/{len(clips)}  {head}'
        part = f'{base}-part{i}.mp4'
        cmd = [sys.executable, os.path.join(HERE, 'ians_reel.py'), c['file'], head, part, '--max', f'{most:.2f}', '--no-bar']
        if c.get('captions'):
            cmd += ['--captions', c['captions']]
        if i == 0:
            cmd += ['--hook', plan['hook'], '--label', LABEL.get(kind, '')]
        else:
            cmd += ['--no-hook']
        if i == len(clips) - 1:
            cmd += ['--cta', plan['outro']]
        else:
            cmd += ['--no-cta']
        subprocess.check_call(cmd)
        parts.append(part)
    order = before + parts + after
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
    voice = plan.get('signoff_voice') or ''
    if voice and os.path.exists(voice):
        vlen = seconds(voice)
        start = max(0.0, total - vlen - 0.4)
        ms = int(start * 1000)
        inputs += ['-i', voice]
        chain += (f";[a]volume=enable='between(t,{start:.2f},{total + 1:.2f})':volume=0.22[ad];"
                  f'[{len(order)}:a]aresample=44100,aformat=channel_layouts=stereo,adelay={ms}|{ms},volume=1.6[vo];'
                  f'[ad][vo]amix=inputs=2:duration=first:normalize=0[am]')
        amap = '[am]'
    else:
        amap = '[a]'
    subprocess.check_call(['ffmpeg', '-y', '-v', 'error'] + inputs + ['-filter_complex', chain, '-map', '[v]', '-map', amap,
                           '-c:v', 'libx264', '-preset', 'medium', '-crf', '22', '-maxrate', f'{kbps}k', '-bufsize', f'{kbps * 2}k',
                           '-r', '30', '-c:a', 'aac', '-b:a', '128k', '-ar', '44100', '-movflags', '+faststart', out])
    for p in parts:
        os.remove(p)
    print(json.dumps({'out': out, 'seconds': round(seconds(out), 1), 'clips': len(parts), 'anchor_parts': len(before + after)}))


if __name__ == '__main__':
    main()
