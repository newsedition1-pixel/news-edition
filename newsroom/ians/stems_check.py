"""Sample check only: the level of the music against the narrator and against each byte, from the stems that
BULLETIN_STEMS writes (one file per part and kind: -voice, -byte, -music). For each part it gives the foreground's
loudness, the music's loudness over the same moments (only where the voice or byte is sounding), and the gap.
  stems_check.py STEMS_DIR > stems.txt"""
import glob
import math
import os
import re
import subprocess
import sys


def momentary(path):
    """Momentary loudness (LUFS) every 0.1 s."""
    r = subprocess.run(['ffmpeg', '-v', 'info', '-i', path, '-af', 'ebur128', '-f', 'null', '-'], capture_output=True, text=True)
    return [float(m) for m in re.findall(r'M:\s*(-?[0-9.]+)', r.stderr.split('Summary:')[0])]


def avg(vals):
    vals = [v for v in vals if v > -120]
    if not vals:
        return None
    return 10 * math.log10(sum(10 ** (v / 10) for v in vals) / len(vals))


d = sys.argv[1]
parts = sorted({re.sub(r'-(voice|byte|music)\.wav$', '', os.path.basename(f)) for f in glob.glob(f'{d}/*.wav')})
worst = None
for p in parts:
    fg_kind = 'voice' if os.path.exists(f'{d}/{p}-voice.wav') else ('byte' if os.path.exists(f'{d}/{p}-byte.wav') else None)
    mus = f'{d}/{p}-music.wav'
    if not fg_kind:
        print(f'{p}: music only, {avg(momentary(mus)):.1f} LUFS (momentary average)' if os.path.exists(mus) else f'{p}: nothing')
        continue
    fg = momentary(f'{d}/{p}-{fg_kind}.wav')
    if not os.path.exists(mus):
        print(f'{p}: {fg_kind} {avg([v for v in fg if v > -40]):.1f} LUFS, no music')
        continue
    mu = momentary(mus)
    n = min(len(fg), len(mu))
    on = [i for i in range(n) if fg[i] > -40]
    f_l, m_l = avg([fg[i] for i in on]), avg([mu[i] for i in on])
    if m_l is None or m_l < -70:
        print(f'{p}: {fg_kind} {f_l:.1f} LUFS, no music while it sounds')
        continue
    gap = f_l - m_l
    worst = gap if worst is None else min(worst, gap)
    print(f'{p}: {fg_kind} {f_l:.1f} LUFS, music {m_l:.1f} LUFS over the same moments, {gap:.1f} LU under')
print(f'smallest gap: {worst:.1f} LU' if worst is not None else 'no music under any voice or byte')
