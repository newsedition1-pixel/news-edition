#!/usr/bin/env python3
"""What the pictures of a clip are made of, for the TV-style packages (tv-package.mjs): local, no paid call, nobody is identified.

  ians_shots.py frames clip.mp4 '[[a, b], ...]'  -> {"framed": [true, ...]}: shots that are the agency's own graphic (split screens in a
                                                    frame, text cards, stills), not footage
  ians_shots.py panel clip.mp4 start end         -> {"panel": [x, y, w, h], "framed": true|false}: where the speaker's picture sits

  ians_shots.py same '[[clip, a, b], ...]'     -> {"same": [false, true, ...]}: shots whose picture was already in an earlier one (the
                                                    agency cuts the same footage into several clips), so nothing is shown twice

  ians_shots.py faces clip.mp4 '[[a, b], ...]'   -> {"faces": [true, false, ...]}: shots in which somebody's face is big enough to be
                                                    recognised. Found, never identified. No answer at all when faces cannot be found here.

An agency package shows its speakers side by side in a coloured frame, the one who speaks in colour and moving, the others grey and
still. Such a frame never goes on our screen: footage shots inside one are left out, and a speaker is cut out of it (the part of the
picture that moves). Real footage moves at its edges too; a frame does not (1 Jan 2027 clips: edges of footage changed by 7 to 90 grey
levels from one look to the next, edges of a frame by less than 1.2). Shares of the picture, 0 to 1. Any failure says "footage".
"""
import json
import subprocess
import sys

import numpy as np

W, H = 320, 180
STILL = 1.5


def look(path, a, b, n=8):
    """n small frames spread over [a, b]."""
    fps = max(0.5, n / max(0.4, b - a))
    raw = subprocess.check_output(['ffmpeg', '-v', 'error', '-nostdin', '-ss', f'{a:.2f}', '-t', f'{b - a:.2f}', '-i', path, '-an', '-vf', f'fps={fps:.3f},scale={W}:{H}', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'])
    return np.frombuffer(raw, np.uint8).reshape(-1, H, W, 3).astype(np.float32)


def moves(v):
    """How much each point changes from one look to the next."""
    return np.abs(np.diff(v, axis=0)).mean((0, 3)) if len(v) > 1 else np.zeros((H, W), np.float32)


def is_framed(v):
    d = moves(v)
    edge = np.concatenate([d[:5].ravel(), d[-5:].ravel(), d[:, :5].ravel(), d[:, -5:].ravel()])
    return bool(np.percentile(edge, 90) < STILL)


def is_split(v):
    """Two films side by side, each moving: a hard upright line at one place in every look. A wall or a door frame moves with the camera or ends somewhere."""
    step = np.abs(np.diff(v.mean(3), axis=2))  # looks, rows, columns - 1
    line = (step > 14).mean(1)[:, W // 8:-W // 8]
    return bool((np.median(line, 0) > 0.72).any() and line.max(1).min() > 0.5)


def is_greyed(v):
    """The agency's picture with grey copies of itself left and right (or the other half grey): colour in the middle, none at the sides."""
    sat = (v.max(3) - v.min(3)).mean(0)
    left, right, mid = sat[:, :W // 8].mean(), sat[:, -W // 8:].mean(), sat[:, W * 3 // 8:W * 5 // 8].mean()
    return bool(max(left, right) < 5 and mid > 14)


def runs(on, gap=3):
    """Stretches of True, small gaps closed: [(from, to)]."""
    out, start, last = [], None, None
    for i, x in enumerate(on):
        if x:
            if start is None:
                start = i
            elif i - last > gap:
                out.append((start, last + 1))
                start = i
            last = i
    if start is not None:
        out.append((start, last + 1))
    return out


def panel(v):
    """The moving window of a framed picture, a little inside its edges (rounded corners, white lines)."""
    d = moves(v)
    on = d > STILL
    cols = runs(on.mean(0) > 0.25)
    if not cols:
        return None
    x0, x1 = max(cols, key=lambda r: float(d[:, r[0]:r[1]].sum()))
    rows = runs(on[:, x0:x1].mean(1) > 0.25)
    if not rows:
        return None
    y0, y1 = max(rows, key=lambda r: r[1] - r[0])
    if x1 - x0 < 0.15 * W or y1 - y0 < 0.3 * H:
        return None
    px, py = 0.03 * (x1 - x0), 0.03 * (y1 - y0)
    x0, x1, y0, y1 = x0 + px, x1 - px, y0 + py, y1 - py
    return [round(x0 / W, 4), round(y0 / H, 4), round((x1 - x0) / W, 4), round((y1 - y0) / H, 4)]


def bars(v):
    """The part of the picture inside dark bars (an upright phone film in a wide frame), or None."""
    lum = v.max(0).max(2)
    cols = np.flatnonzero((lum > 28).mean(0) > 0.05)
    rows = np.flatnonzero((lum > 28).mean(1) > 0.05)
    if len(cols) < 0.1 * W or len(rows) < 0.1 * H:
        return None
    x0, x1, y0, y1 = cols[0], cols[-1] + 1, rows[0], rows[-1] + 1
    if x1 - x0 > 0.93 * W and y1 - y0 > 0.93 * H:
        return None
    return [round((x0 + 1) / W, 4), round((y0 + 1) / H, 4), round((x1 - x0 - 2) / W, 4), round((y1 - y0 - 2) / H, 4)]


def sketch(path, t):
    """One frame as a small grey picture without its overall light, to compare shots."""
    raw = subprocess.check_output(['ffmpeg', '-v', 'error', '-nostdin', '-ss', f'{t:.2f}', '-i', path, '-frames:v', '1', '-vf', 'scale=32:18,format=gray', '-f', 'rawvideo', '-'])
    v = np.frombuffer(raw, np.uint8)[:576].astype(np.float32)
    return (v - v.mean()) / (v.std() + 4)


def same(shots, near=0.8):
    """Three moments of each shot against the three of every earlier one: alike when two of them find their like. The next
    piece of a long shot is not compared with the one before it. Measured 2 Jan 2027: one scene 0.84 and more, different ones at most 0.35."""
    out, seen = [], []
    for clip, a, b in shots:
        try:
            mine = [sketch(clip, a + (b - a) * f) for f in (0.15, 0.5, 0.85)]
        except Exception:  # noqa: BLE001
            out.append(False)
            continue
        hit = any(sum(max(float((m * o).mean()) for o in old) > near for m in mine) >= 2 for c, old, end in seen if c != clip or a - end > 1.0)
        out.append(hit)
        seen.append((clip, mine, b))
    return out


FACE_H = 0.075  # of the picture's height: from here a viewer knows who it is
FACE_SURE = 0.6


def shows_face(finder, path, a, b, n=6):
    """True when in any of n looks a face is that big (turned heads and profiles too: the finder of ians_blur.py)."""
    raw = subprocess.check_output(['ffmpeg', '-v', 'error', '-nostdin', '-ss', f'{a + 0.05:.2f}', '-t', f'{max(0.3, b - a - 0.1):.2f}', '-i', path, '-an',
                                   '-vf', f'fps={n / max(0.4, b - a):.3f},scale=1280:720:force_original_aspect_ratio=decrease,pad=1280:720', '-f', 'rawvideo', '-pix_fmt', 'bgr24', '-'])
    looks = np.frombuffer(raw, np.uint8).reshape(-1, 720, 1280, 3)
    return not len(looks) or any(f[3] >= FACE_H * 720 and f[4] >= FACE_SURE for v in looks for f in finder.faces(v))


def main():
    mode, path = sys.argv[1:3]
    if mode == 'faces':
        from ians_blur import Finder
        finder = Finder()
        out = []
        for a, b in json.loads(sys.argv[3]):
            try:
                out.append(bool(shows_face(finder, path, a, b)))
            except Exception:  # noqa: BLE001 (not sure = a face)
                out.append(True)
        print(json.dumps({'faces': out}))
        return
    if mode == 'same':
        print(json.dumps({'same': same(json.loads(path))}))
        return
    if mode == 'frames':
        shots = json.loads(sys.argv[3])
        framed, inner = [], []
        for a, b in shots:
            try:
                v = look(path, a, b)
                box = bars(v)
                inner.append(box)
                framed.append(box is None and (is_framed(v) or is_split(v) or is_greyed(v)))
            except Exception:  # noqa: BLE001
                framed.append(False)
                inner.append(None)
        print(json.dumps({'framed': framed, 'inner': inner}))
    else:
        v = look(path, float(sys.argv[3]), float(sys.argv[4]), 12)
        box = bars(v)
        framed = box is None and is_framed(v)
        print(json.dumps({'framed': framed, 'panel': panel(v) if framed else box}))


if __name__ == '__main__':
    main()
