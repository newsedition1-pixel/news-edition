#!/usr/bin/env python3
"""facecrop.py in.jpg out.png [width in faces, 2.5]: crops a person's photo to a 5:6 portrait around the largest face (OpenCV's
face detectors). Exits 2 when no clear face is found, so the package shows no photo rather than a body without a face.

A find counts only when most of the detectors see a face there on a second look: on 1 Jan 2027 one of them took a patch of
background above a bowler's shoulder for a face, and the package showed a photo without a head."""
import sys
import cv2
from PIL import Image

DETECTORS = ('haarcascade_frontalface_default.xml', 'haarcascade_frontalface_alt.xml', 'haarcascade_frontalface_alt2.xml', 'haarcascade_profileface.xml')
SECOND = 400  # a find is looked at again on this width, whatever its size in the photo


def finders():
    return [cv2.CascadeClassifier(cv2.data.haarcascades + n) for n in DETECTORS]


def same(a, b):
    """Two boxes are one face: each centre lies well inside the other, and the sizes are alike."""
    dx, dy = abs(a[0] + a[2] / 2 - b[0] - b[2] / 2), abs(a[1] + a[3] / 2 - b[1] - b[3] / 2)
    return max(dx, dy) < 0.35 * min(a[2], b[2]) and 0.55 < a[2] / b[2] < 1.8


def candidates(gray, dets):
    """(boxes, detectors that must agree): every box the frontal detector finds, or with none the profile detector; largest first."""
    h, w = gray.shape
    ms = (max(40, w // 25), max(40, w // 25))
    for det, need in ((dets[0], 3), (dets[3], 2)):
        for g in (gray, cv2.equalizeHist(gray)):
            found = det.detectMultiScale(g, scaleFactor=1.08, minNeighbors=5, minSize=ms)
            if len(found):
                return sorted((tuple(int(v) for v in f) for f in found), key=lambda f: -f[2] * f[3]), need
    return [], 0


def votes(gray, box, dets):
    """How many of the detectors see a face at `box`, looking at it again in the middle of its surroundings."""
    h, w = gray.shape
    x, y, fw, fh = box
    x0, y0, x1, y1 = max(0, int(x - fw * 0.7)), max(0, int(y - fh * 0.7)), min(w, int(x + fw * 1.7)), min(h, int(y + fh * 1.7))
    part = gray[y0:y1, x0:x1]
    k = SECOND / part.shape[1]
    part = cv2.resize(part, None, fx=k, fy=k, interpolation=cv2.INTER_AREA if k < 1 else cv2.INTER_CUBIC)
    want = ((x - x0) * k, (y - y0) * k, fw * k, fh * k)
    seen = 0
    for i, det in enumerate(dets):
        flips = (False, True) if i == 3 else (False,)  # the profile detector knows faces that look left
        hit = False
        for flip in flips:
            p = cv2.flip(part, 1) if flip else part
            for b in det.detectMultiScale(p, scaleFactor=1.05, minNeighbors=4, minSize=(int(want[2] * 0.5),) * 2):
                b = tuple(float(v) for v in b)
                if flip:
                    b = (part.shape[1] - b[0] - b[2], b[1], b[2], b[3])
                hit = hit or same(b, want)
        seen += hit
    return seen


def frame(box, w, h, wide):
    """A head-and-shoulders frame: the face about 40% of the width, a little above the middle."""
    x, y, fw, fh = box
    cw = min(w, int(fw * wide))
    ch = min(h, int(cw * 6 / 5))
    cw = min(cw, int(ch * 5 / 6))
    cx, cy = x + fw / 2, y + fh / 2
    x0 = int(min(max(0, cx - cw / 2), w - cw))
    y0 = int(min(max(0, cy - ch * (0.40 if wide > 2 else 0.46)), h - ch))
    return x0, y0, cw, ch


def main():
    src, dst = sys.argv[1], sys.argv[2]
    wide = float(sys.argv[3]) if len(sys.argv) > 3 else 2.5  # width of the crop, in face widths
    img = cv2.imread(src)
    if img is None:
        return 2
    h, w = img.shape[:2]
    gray = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)
    dets = finders()
    found, need = candidates(gray, dets)
    if dst == '-':  # only asked whether a person is large in the picture (a place photo must not have one): one detector is enough
        return 0 if found and found[0][2] > 0.10 * w else 2
    faces = []
    for box in found:
        v = votes(gray, box, dets)
        if v >= need:
            faces.append((box, v))
        else:
            print(f'not a face for {need} detectors ({v}): {box}')
    # A neck or a shirt can pass with three; a face of about the same size that all four see comes first.
    sure = [f for f in faces if f[1] == len(dets) and f[0][2] >= 0.5 * faces[0][0][2]]
    for box, v in sure + [f for f in faces if f not in sure]:
        x0, y0, cw, ch = frame(box, w, h, wide)
        if cw < 160:
            continue
        Image.open(src).convert('RGB').crop((x0, y0, x0 + cw, y0 + ch)).save(dst)
        print(f'face {box[2]}x{box[3]} at {box[0]},{box[1]} ({v} of {len(dets)} detectors); crop {cw}x{ch} at {x0},{y0}')
        return 0
    return 2


if __name__ == '__main__':
    sys.exit(main())
