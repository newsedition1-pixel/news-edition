#!/usr/bin/env python3
"""Faces made unrecognisable in a crime story (Haryana packages, 1 Jan 2027: in the Karnal shooting package people standing beside a
policeman could be taken for the accused). Local, no paid call; faces are found, never identified.

  ians_blur.py --ready                      exit 0 when the face finder works here
  ians_blur.py in.mp4 out.mp4               every face
  ians_blur.py in.mp4 out.mp4 --speaker     a person speaking: they stay sharp, everybody and everything behind them is soft

Every frame is searched, at full and double size. Finds are joined to tracks, so a face that is missed for a moment (turned, half
hidden) stays covered: between two finds the place is carried over, and a third of a second before and after. The sound is copied.
Finder: YuNet (OpenCV zoo, MIT licence, assets/facefinder), with opencv-python-headless 4.9 or later.
"""
import os
import subprocess
import sys

import cv2
import numpy as np

MODEL = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'assets', 'facefinder', 'face_detection_yunet_2023mar.onnx')
LOW = 0.35    # a find counts from here …
SURE = 0.6    # … when its track has one this good …
FAIR = 0.45   # … or is found for half a second at this or better (walls and uniforms give weaker finds)
# Without a speaker in front (there the background is soft anyway) a track must be a better one, by size. Measured on 1 Jan 2027: a belly,
# a windscreen, a headlight and paving reached 0.79 when big, and a big cover there spoils the shot; faces reached 0.85 to 0.95, turned
# or hooded small ones 0.70.
BIG = 0.055   # from this part of the picture's height a find is big
BIG_SURE, BIG_GOOD, BIG_FAIR = 0.85, 0.8, 0.65  # its best find, or its best and its usual one together
SMALL_SURE = 0.68
GAP_S = 1.5   # the longest gap in a track that is carried over
AIR_S = 0.33  # covered before the first and after the last find
FF = ['ffmpeg', '-y', '-v', 'error']


median = lambda v: float(np.median(v))


def overlap(a, b):
    x = min(a[0] + a[2], b[0] + b[2]) - max(a[0], b[0])
    y = min(a[1] + a[3], b[1] + b[3]) - max(a[1], b[1])
    return max(0, x) * max(0, y) / max(1e-6, min(a[2] * a[3], b[2] * b[3]))


class Finder:
    def __init__(self):
        self.nets = {}

    def at(self, img, k):
        h, w = int(img.shape[0] * k), int(img.shape[1] * k)
        net = self.nets.get((w, h))
        if net is None:
            net = self.nets[(w, h)] = cv2.FaceDetectorYN.create(MODEL, '', (w, h), LOW, 0.3, 500)
        _, found = net.detect(cv2.resize(img, (w, h)) if k != 1 else img)
        return [] if found is None else [[float(v) / k for v in r[:4]] + [float(r[14])] for r in found]

    def faces(self, img):
        """Boxes [x, y, w, h, score]; one face found at both sizes counts once."""
        h, w = img.shape[:2]
        base = min(1.0, 1280 / max(w, h))
        out = []
        for b in sorted(self.at(img, base) + self.at(img, base * 2), key=lambda r: -r[4]):
            if b[3] > 0.95 * h or b[2] < 6 or any(overlap(b, o) > 0.5 for o in out):
                continue
            out.append(b)
        return out


def frames(path):
    cap = cv2.VideoCapture(path)
    while True:
        ok, f = cap.read()
        if not ok:
            return
        yield f


def cut(a, b):
    """A new shot: most of the picture changed at once."""
    return a is not None and float(np.mean(cv2.absdiff(a, b))) > 28


def tracks_of(finds, cuts, fps, shape=None):
    """Finds joined over time. finds: per frame a list of boxes; cuts: frames where a new shot starts; shape: of the picture."""
    live, done = [], []
    for i, boxes in enumerate(finds):
        if i in cuts:
            done, live = done + live, []
        for t in [t for t in live if i - t['at'][-1] > GAP_S * fps]:
            live.remove(t)
            done.append(t)
        free = list(boxes)
        for t in sorted(live, key=lambda t: -len(t['at'])):
            last, ago = t['box'][-1], i - t['at'][-1]

            def far(b):
                size = max(b[3], last[3])
                near = np.hypot(b[0] + b[2] / 2 - last[0] - last[2] / 2, b[1] + b[3] / 2 - last[1] - last[3] / 2) / size
                return near if near < 0.6 + 0.03 * ago and 0.45 < b[3] / last[3] < 2.2 else None
            best = min((b for b in free if far(b) is not None), key=far, default=None)
            if best is not None:
                t['at'].append(i)
                t['box'].append(best)
                free.remove(best)
        live += [{'at': [i], 'box': [b]} for b in free]
    tall = shape[0] if shape else 0

    def real(t):
        scores = [b[4] for b in t['box']]
        if tall:
            if median([b[3] for b in t['box']]) < BIG * tall:
                return max(scores) >= SMALL_SURE
            return max(scores) >= BIG_SURE or (max(scores) >= BIG_GOOD and median(scores) >= BIG_FAIR)
        return max(scores) >= SURE or (len(t['at']) >= 0.5 * fps and median(scores) >= FAIR)
    return [t for t in done + live if real(t)]


def spread(t, fps, first, end):
    """The track's box for every frame it covers, gaps and edges included; smoothed, so the cover does not tremble."""
    a, z = max(first, t['at'][0] - int(AIR_S * fps)), min(end, t['at'][-1] + 1 + int(AIR_S * fps))
    span = np.arange(a, z)
    cols = []
    for k in range(4):
        v = np.interp(span, t['at'], [b[k] for b in t['box']])
        n = min(5, len(v))
        cols.append(np.convolve(np.pad(v, (n // 2, n - 1 - n // 2), 'edge'), np.ones(n) / n, 'valid'))
    return {int(i): [float(c[j]) for c in cols] for j, i in enumerate(span)}


def oval(shape, b, grow):
    """A soft oval over the head: hair, hood and chin with it."""
    x, y, w, h = b
    m = np.zeros(shape[:2], np.float32)
    cv2.ellipse(m, (int(x + w / 2), int(y + h * 0.46)), (max(4, int(w * grow / 2 * 1.08)), max(4, int(h * grow / 2))), 0, 0, 360, 1.0, -1)
    k = max(3, int(w * 0.12)) | 1
    return cv2.GaussianBlur(m, (k, k), 0)


def cover(img, boxes, keep=None):
    """The faces reduced to a few soft patches of colour: what was there cannot be worked out again."""
    out = img
    for b in boxes:
        x, y, w, h = b
        pad = 0.6
        x0, y0 = max(0, int(x - w * pad)), max(0, int(y - h * pad))
        x1, y1 = min(img.shape[1], int(x + w * (1 + pad))), min(img.shape[0], int(y + h * (1 + pad)))
        if x1 - x0 < 4 or y1 - y0 < 4:
            continue
        part = out[y0:y1, x0:x1]
        few = cv2.resize(part, (7, 7), interpolation=cv2.INTER_AREA)
        soft = cv2.resize(few, (x1 - x0, y1 - y0), interpolation=cv2.INTER_CUBIC)
        m = oval(part.shape, (x - x0, y - y0, w, h), 1.5)
        if keep is not None:
            m = m * (1 - front(part.shape, (keep[0] - x0, keep[1] - y0, keep[2], keep[3])))
        if out is img:
            out = img.copy()
        out[y0:y1, x0:x1] = (part * (1 - m[..., None]) + soft * m[..., None]).astype(np.uint8)
    return out


def person(shape, b):
    """Where a speaker is, from the place of the face: head with hair, and the shoulders below it. Soft edge."""
    x, y, w, h = b
    m = np.zeros(shape[:2], np.float32)
    cx = x + 0.46 * w
    cv2.ellipse(m, (int(cx), int(y + 0.28 * h)), (int(0.74 * w), int(0.88 * h)), 0, 0, 360, 1.0, -1)
    neck, low = y + 0.95 * h, max(shape[0], int(y + 2 * h))
    cv2.fillPoly(m, [np.array([[cx - 0.55 * w, neck], [cx + 0.55 * w, neck], [cx + 1.5 * w, neck + 0.75 * h], [cx + 1.5 * w, low], [cx - 1.5 * w, low], [cx - 1.5 * w, neck + 0.75 * h]], np.int32)], 1.0)
    k = max(3, int(w * 0.16)) | 1
    return cv2.GaussianBlur(m, (k, k), 0)


def front(shape, b):
    """The speaker's face alone: a face right beside it is covered up to here."""
    x, y, w, h = b
    m = np.zeros(shape[:2], np.float32)
    cv2.ellipse(m, (int(x + 0.47 * w), int(y + 0.3 * h)), (int(0.6 * w), int(0.8 * h)), 0, 0, 360, 1.0, -1)
    k = max(3, int(w * 0.06)) | 1
    return cv2.GaussianBlur(m, (k, k), 0)


def behind(img, b):
    """The picture with everything but the speaker soft, as a lens does it: nobody behind them can be recognised, found or not."""
    f = 8
    small = cv2.resize(img, (max(2, img.shape[1] // f), max(2, img.shape[0] // f)), interpolation=cv2.INTER_AREA)
    soft = cv2.resize(cv2.GaussianBlur(small, (0, 0), max(1.5, b[2] * 0.075 / f)), (img.shape[1], img.shape[0]), interpolation=cv2.INTER_CUBIC)
    m = person(img.shape, b)[..., None]
    return (img * m + soft * (1 - m)).astype(np.uint8)


def plan_of(source, fps, speaker=False, box=None):
    """Per frame: the boxes to cover, and the speaker's own box. box = [x, y, w, h], the part of the picture that is searched."""
    finder, finds, cuts, before, shape = Finder(), [], [0], None, None
    for i, f in enumerate(source()):
        if box:
            f = f[box[1]:box[1] + box[3], box[0]:box[0] + box[2]]
        small = cv2.resize(f, (96, 96), interpolation=cv2.INTER_AREA)
        if cut(before, small):
            cuts.append(i)
        before, shape = small, f.shape
        finds.append([[b[0] + (box[0] if box else 0), b[1] + (box[1] if box else 0)] + b[2:] for b in finder.faces(f)])
    n = len(finds)
    tracks = tracks_of(finds, set(cuts), fps, None if speaker else shape)
    main = []
    if speaker and tracks:
        big = max(tracks, key=lambda t: median([b[3] for b in t['box']]) * len(t['at']) ** 0.5)
        tall = median([b[3] for b in big['box']])
        where = spread(big, n, 0, n)  # a quote is one shot: the speaker's place holds from its first to its last frame

        def same(t):
            return median([b[3] for b in t['box']]) > 0.6 * tall and median([overlap(b, where[i]) for i, b in zip(t['at'], t['box'])]) > 0.5
        main = [t for t in tracks if t is big or same(t)]
    keep = {}
    if main:  # one quote, one speaker: held from the first frame to the last
        at = sorted({i: b for t in reversed(main) for i, b in zip(t['at'], t['box'])}.items())
        keep = spread({'at': [i for i, _ in at], 'box': [b for _, b in at]}, max(fps, n * 4), 0, n)
    todo = {}
    for t in tracks:
        if any(t is m for m in main):
            continue
        first = max(c for c in cuts if c <= t['at'][0])
        end = min([c for c in cuts if c > t['at'][0]] + [n])
        for i, b in spread(t, fps, first, end).items():
            todo.setdefault(i, []).append(b)
    return todo, keep, n


def treat(img, boxes, keep=None):
    return cover(behind(img, keep) if keep is not None else img, boxes, keep)


def blur(path, out, speaker=False, enc=('-c:v', 'libx264', '-preset', 'veryfast', '-crf', '17', '-pix_fmt', 'yuv420p')):
    cap = cv2.VideoCapture(path)
    fps = cap.get(cv2.CAP_PROP_FPS) or 30
    cap.release()
    todo, keep, n = plan_of(lambda: frames(path), fps, speaker)
    if speaker and not keep:
        speaker = False  # nobody to keep: every face is covered
    pipe = None
    for i, f in enumerate(frames(path)):
        if pipe is None:
            pipe = subprocess.Popen(FF + ['-f', 'rawvideo', '-pix_fmt', 'bgr24', '-s', f'{f.shape[1]}x{f.shape[0]}', '-r', f'{fps:.6f}', '-i', '-', '-i', path,
                                          '-map', '0:v', '-map', '1:a?', *enc, '-c:a', 'copy', '-movflags', '+faststart', out], stdin=subprocess.PIPE)
        pipe.stdin.write(treat(f, todo.get(i, []), keep.get(i)).tobytes())
    if pipe is None:
        raise SystemExit('no picture in the clip')
    pipe.stdin.close()
    if pipe.wait():
        raise SystemExit('the blurred clip was not written')
    return {'frames': n, 'covered': len(todo), 'faces': max([len(v) for v in todo.values()] or [0])}


def main():
    if sys.argv[1:] == ['--ready']:
        Finder().faces(np.zeros((240, 320, 3), np.uint8))
        return
    args = [a for a in sys.argv[1:] if a != '--speaker']
    if len(args) != 2:
        raise SystemExit(__doc__)
    print(blur(args[0], args[1], '--speaker' in sys.argv))


if __name__ == '__main__':
    main()
