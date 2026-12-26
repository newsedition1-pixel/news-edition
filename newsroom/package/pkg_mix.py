#!/usr/bin/env python3
"""Mix for an automatic package: synth news bed (no samples), whooshes on cuts, hits on the hook,
click + bell on subscribe, and the per-scene voiceover placed at each scene start, ducked.
Usage: pkg_mix.py timeline.json vo_dir out.wav   (vo_dir holds s<scene index>.mp3)"""
import numpy as np, subprocess, wave, json, sys, os
SR = 44100
tl = json.load(open(sys.argv[1])); vodir = sys.argv[2]; OUT = sys.argv[3]
TOTAL = tl['total']
N = int(SR * TOTAL)
t = np.arange(N) / SR
rng = np.random.default_rng(7)
def note(f):
    return 440.0 * 2 ** ((f - 69) / 12)
start, end = 0.0, TOTAL - 2.5
music = np.zeros(N)
bpm = 120; beat = 60 / bpm; bar = 4 * beat
# chord progression Dm Bb F C (2 bars each)
prog = [[50, 53, 57, 62], [46, 50, 53, 58], [53, 57, 60, 65], [48, 52, 55, 60]]
roots = [38, 34, 41, 36]
# pad
for k in range(int((end - start) / (2 * bar)) + 1):
    t0 = start + k * 2 * bar
    i0 = int(t0 * SR); n = int(2 * bar * SR)
    if i0 >= N: break
    n = min(n, N - i0)
    tt = np.arange(n) / SR
    e = np.minimum(1, tt / 0.6) * np.minimum(1, (2 * bar - tt) / 0.4)
    ch = prog[k % 4]
    sig = sum(np.sin(2 * np.pi * note(m) * tt) + 0.3 * np.sin(2 * np.pi * note(m) * 2.003 * tt) for m in ch)
    music[i0:i0 + n] += 0.05 * sig * e
    # pulsing bass 8ths
    r = note(roots[k % 4])
    for j in range(16):
        b0 = i0 + int(j * beat / 2 * SR); bn = int(beat / 2 * SR * 0.9)
        if b0 + bn >= N: break
        tb = np.arange(bn) / SR
        bs = np.sin(2 * np.pi * r * tb) + 0.4 * np.sin(2 * np.pi * r * 2 * tb)
        music[b0:b0 + bn] += 0.10 * bs * np.exp(-tb * 6)
    # ticks 16ths
    for j in range(32):
        b0 = i0 + int(j * beat / 4 * SR); bn = int(0.03 * SR)
        if b0 + bn >= N: break
        nz = rng.standard_normal(bn)
        nz = np.diff(np.concatenate([[0], nz]))  # crude highpass
        music[b0:b0 + bn] += (0.025 if j % 4 else 0.04) * nz * np.exp(-np.arange(bn) / SR * 120)
    # soft kick on beats
    for j in range(8):
        b0 = i0 + int(j * beat * SR); bn = int(0.25 * SR)
        if b0 + bn >= N: break
        tb = np.arange(bn) / SR
        f = 55 + 90 * np.exp(-tb * 30)
        music[b0:b0 + bn] += 0.18 * np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-tb * 12)

fx = np.zeros(N)
def hit(t0, amp=0.5):
    i0 = int(t0 * SR); bn = int(1.6 * SR); bn = min(bn, N - i0)
    tb = np.arange(bn) / SR
    f = 45 + 120 * np.exp(-tb * 18)
    s = np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-tb * 3.5)
    nz = rng.standard_normal(bn) * np.exp(-tb * 25) * 0.4
    fx[i0:i0 + bn] += amp * (s + nz)
def whoosh(t0, dur=0.5, amp=0.18):
    i0 = int((t0 - dur / 2) * SR); bn = int(dur * SR)
    if i0 < 0: i0 = 0
    nz = rng.standard_normal(bn)
    # moving lowpass via cumulative smoothing
    k = np.linspace(0.02, 0.6, bn); y = np.zeros(bn); acc = 0.0
    for i in range(bn):
        acc += k[i] * (nz[i] - acc); y[i] = acc
    e = np.sin(np.linspace(0, np.pi, bn)) ** 2
    fx[i0:i0 + bn] += amp * y * e * 3

fx = np.zeros(N)
def hit(t0, amp=0.5):
    i0 = int(t0 * SR); bn = min(int(1.6 * SR), N - i0)
    if bn <= 0: return
    tb = np.arange(bn) / SR
    f = 45 + 120 * np.exp(-tb * 18)
    s = np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-tb * 3.5)
    nz = rng.standard_normal(bn) * np.exp(-tb * 25) * 0.4
    fx[i0:i0 + bn] += amp * (s + nz)
def whoosh(t0, dur=0.5, amp=0.18):
    i0 = max(0, int((t0 - dur / 2) * SR)); bn = min(int(dur * SR), N - i0)
    if bn <= 0: return
    nz = rng.standard_normal(bn)
    k = np.linspace(0.02, 0.6, bn); y = np.zeros(bn); acc = 0.0
    for i in range(bn):
        acc += k[i] * (nz[i] - acc); y[i] = acc
    e = np.sin(np.linspace(0, np.pi, bn)) ** 2
    fx[i0:i0 + bn] += amp * y * e * 3
vo_full = np.zeros(N)
for n, a, b, typ in tl['scenes']:
    if typ == 'sting':
        i0 = int((a - 0.95) * SR); bn = int(0.95 * SR); tb = np.arange(bn) / SR
        riser = rng.standard_normal(bn) * (tb / 0.95) ** 2
        fx[i0:i0 + bn] += 0.12 * np.convolve(riser, np.ones(8) / 8, 'same')
        hit(a + 0.41, 0.7)
        continue
    if a > 0:
        whoosh(a); hit(a + 0.05, 0.18)
    if typ == 'hook':
        hit(0.15, 0.45)
    if typ == 'poll':
        d = b - a
        ts = a + min(4.2, d * 0.6)
        i0 = int((ts + 1.15) * SR); bn = int(0.03 * SR); fx[i0:i0 + bn] += 0.3 * rng.standard_normal(bn) * np.exp(-np.arange(bn) / SR * 200)
        i0 = int((ts + 1.5) * SR); bn = min(int(1.2 * SR), N - i0); tb = np.arange(bn) / SR
        fx[i0:i0 + bn] += 0.08 * (np.sin(2 * np.pi * 1760 * tb) + 0.5 * np.sin(2 * np.pi * 2637 * tb)) * np.exp(-tb * 4)
    f = os.path.join(vodir, f's{n}.mp3')
    if os.path.exists(f):
        raw = subprocess.run(['ffmpeg', '-loglevel', 'error', '-i', f, '-ac', '1', '-ar', str(SR), '-f', 's16le', '-'], capture_output=True).stdout
        v = np.frombuffer(raw, np.int16).astype(np.float64) / 32768
        i0 = int((a + (0.12 if typ == 'hook' else 0.2)) * SR); nb = min(len(v), N - i0)
        vo_full[i0:i0 + nb] += v[:nb]
endt = tl['scenes'][-1][1]
i0 = int(endt * SR); bn = N - i0; tb = np.arange(bn) / SR
fx[i0:] += 0.07 * sum(np.sin(2 * np.pi * note(m) * tb) for m in prog[0]) * np.exp(-tb * 0.8)
a_ = np.abs(vo_full); win = int(0.25 * SR)
envv = np.convolve(a_, np.ones(win) / win, 'same'); envv = np.clip(envv / (envv.max() * 0.35 + 1e-9), 0, 1)
duck = 1 - 0.55 * envv
# Owner 26 Dec 2026: "background music thoda tez hai isko thoda kam krdo": bed about 6 dB lower under the voice (was 0.55), 4 dB lower on the outro (was 1.0).
lvl = np.where(t > endt, 0.6, 0.28)
mix = vo_full + music * lvl * duck + fx * 0.8
mix = mix / np.max(np.abs(mix)) * 0.89
fo = int(1.0 * SR); mix[-fo:] *= np.linspace(1, 0, fo)
with wave.open(OUT, 'wb') as w:
    w.setnchannels(1); w.setsampwidth(2); w.setframerate(SR); w.writeframes((mix * 32767).astype(np.int16).tobytes())
print('ok', len(mix) / SR)
