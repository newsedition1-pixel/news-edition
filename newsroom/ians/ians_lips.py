#!/usr/bin/env python3
"""Do the anchor's lips go with her voice? (TV packages, 2 Jan 2027; the owner had sent back a take whose lips did not match.)

  ians_lips.py clip.mp4 [voice.mp3]  -> {"ok": true|false, "lag": frames, "match": 0..1, "seen": share of frames with a mouth, "why": ""}

Local, no paid call. In each frame the face finder of ians_blur.py gives the corners of the mouth; how far it is open is the dark
inside between the lips, in shares of the mouth's width. That curve is held against how open the vowel is that is heard: an open "aa" is
strong around 1000 Hz, a loud "ee" or "oo" and a closed m, b, p are not, and the mouth is as narrow as they are. The two must rise and
fall together, best with about no shift (lag in frames of 1/25 s, + = lips late), and clearly better so than at any other shift. It
measures timing and opening, not every sound: a wrong shape at the right moment can pass. Anything that cannot be measured is not ok.

Until 2 Jan 2027, 5:30 PM, it was held against loudness alone, with the limit set between three takes only. That refused two paid clips
whose lips, frame by frame, close on every m, b and p and open on every "aa" (loud "ee" sounds with a narrow mouth counted against them).
Measured anew the same evening: the take the owner approved 0.84, those two 0.66; a take he had sent back 0.39. The same voice moved by
0.12 s or more the wrong way, or another voice under the picture (108 pairs, highest 0.47), is refused. One of the two takes of the set he
first sent back measures 0.71: this finds lips that are off, not every clip somebody dislikes. The clip of 2 Jan, 9:30 PM, measures 0.59
and was refused for 'an open mouth in the pauses'; the owner looked at it and approved it, so only real pauses count since then.
"""
import json
import subprocess
import sys

import numpy as np

FPS, W, H = 25, 1280, 720
LAGS = (-3, 1)  # lips open a moment before the sound; outside this a viewer sees it
MATCH_MIN = 0.56  # below the lowest take the owner approved (0.59), above another voice under the picture (80 pairs, none passes)
LEAD = 0.25


def corr(x, y):
    x, y = x - x.mean(), y - y.mean()
    return float((x * y).sum() / np.sqrt((x * x).sum() * (y * y).sum() + 1e-9))


def smooth(x, n=3):
    return np.convolve(np.pad(x, n // 2, mode='edge'), np.ones(n) / n, 'valid')


def opening(img, r, c):
    """Dark inside of the mouth between its corners r and c, in shares of the mouth's width squared."""
    cx, cy, mw = (r[0] + c[0]) / 2, (r[1] + c[1]) / 2, max(8.0, abs(c[0] - r[0]))
    x0, x1, y0, y1 = int(cx - 0.42 * mw), int(cx + 0.42 * mw), int(cy - 0.35 * mw), int(cy + 0.6 * mw)
    box = img[max(0, y0):y1, max(0, x0):x1].astype(np.float32)
    if box.size < 60:
        return None
    light = box.max(2)
    skin = np.percentile(light, 85)
    return float((light < 0.42 * skin).sum()) / mw ** 2


def curve(path):
    import cv2
    from ians_blur import LOW, MODEL
    net = cv2.FaceDetectorYN.create(MODEL, '', (W // 2, H // 2), LOW, 0.3, 50)
    p = subprocess.Popen(['ffmpeg', '-v', 'error', '-nostdin', '-i', path, '-an', '-vf', f'fps={FPS},scale={W}:{H}:force_original_aspect_ratio=increase,crop={W}:{H}',
                          '-f', 'rawvideo', '-pix_fmt', 'bgr24', '-'], stdout=subprocess.PIPE)
    out = []
    while True:
        raw = p.stdout.read(W * H * 3)
        if len(raw) < W * H * 3:
            break
        img = np.frombuffer(raw, np.uint8).reshape(H, W, 3)
        _, found = net.detect(cv2.resize(img, (W // 2, H // 2)))
        best = max(found, key=lambda f: f[2] * f[3]) if found is not None and len(found) else None
        out.append(None if best is None else opening(img, (best[10] * 2, best[11] * 2), (best[12] * 2, best[13] * 2)))
    p.wait()
    return out


def voice(path):
    """(how open the vowel is, loudness), one of each per frame."""
    a = np.frombuffer(subprocess.check_output(['ffmpeg', '-v', 'error', '-nostdin', '-i', path, '-vn', '-ac', '1', '-ar', '16000', '-f', 'f32le', '-']), np.float32)
    hop, half = 16000 // FPS, 400
    pad = np.pad(a, half)
    n = len(a) // hop
    if not n:
        return np.zeros(0), np.zeros(0)
    power = np.array([np.abs(np.fft.rfft(pad[i * hop + hop // 2:i * hop + hop // 2 + 2 * half] * np.hanning(2 * half), 1600)) ** 2 for i in range(n)])  # 10 Hz steps
    band = lambda lo, hi: power[:, lo // 10:hi // 10].sum(1)
    total = band(100, 4000) + 1e-9
    loud = total ** 0.25
    return band(600, 1300) / (band(150, 450) + band(600, 1300) + 1e-4 * total.max()) * loud, loud


def pauses(quiet, least=6):
    """Only silences of a quarter of a second or more: the closure of a 'k' or 't' is also silent, and the mouth may stand open in it."""
    edge = np.flatnonzero(np.diff(np.concatenate(([0], quiet.astype(int), [0]))))
    out = np.zeros(len(quiet), bool)
    for a, z in zip(edge[::2], edge[1::2]):
        out[a:z] = z - a >= least
    return out


def verdict(mouth, vowel, loud):
    n = min(len(mouth), len(vowel))
    seen = sum(m is not None for m in mouth[:n]) / max(1, n)
    res = {'ok': False, 'lag': None, 'match': 0.0, 'seen': round(seen, 2), 'why': ''}
    if n < 3 * FPS or seen < 0.95:
        return {**res, 'why': 'the mouth cannot be followed'}
    idx = np.array([i for i in range(n) if mouth[i] is not None])
    m = smooth(np.interp(np.arange(n), idx, np.array([mouth[i] for i in idx])))
    e, quiet = smooth(vowel[:n]), smooth(loud[:n])
    quiet = pauses(quiet < 0.25 * np.percentile(quiet, 90))
    lags = range(-15, 16)
    score = {k: corr(m[max(0, k):n + min(0, k)], e[max(0, -k):n - max(0, k)]) for k in lags}
    lag = max(score, key=score.get)
    near = max(score[k] for k in range(LAGS[0], LAGS[1] + 1))
    far = max(v for k, v in score.items() if abs(k + 1) > 6)
    rest = float(m[~quiet].mean() - m[quiet].mean()) / (float(m.std()) + 1e-9) if quiet.sum() >= 5 else 9.0
    res.update(lag=int(lag), match=round(near, 3), lead=round(near - far, 3), rest=round(rest, 2))
    if near < MATCH_MIN:
        res['why'] = 'the mouth does not move with the voice'
    elif not LAGS[0] <= lag <= LAGS[1] or near - far < LEAD:
        res['why'] = f'the lips are {abs(lag + 1) / FPS:.2f} s off'
    elif rest < 0:
        res['why'] = 'the mouth is more open in the pauses than in speech'
    else:
        res['ok'] = True
    return res


def main():
    try:
        r = verdict(curve(sys.argv[1]), *voice(sys.argv[2] if len(sys.argv) > 2 else sys.argv[1]))
    except Exception as e:  # noqa: BLE001
        r = {'ok': False, 'why': f'not measured: {str(e)[:120]}'}
    print(json.dumps(r))


if __name__ == '__main__':
    main()
