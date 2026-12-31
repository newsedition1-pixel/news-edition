#!/usr/bin/env python3
"""Where the speaker's face is in a clip (Haryana packages): local, no paid call, nobody is identified.

  ians_face.py crop clip.mp4 start end          -> {"crop": [x, y, w, h]} in shares of the picture, or {"crop": null}
  ians_face.py heads clip.mp4 '[[a, b], ...]'   -> {"heads": [true, false, ...]}: which shots are only a talking face

crop frames the speaker closer, ending just under the chin, so the microphones of other channels in front of them stay outside.
heads lets the narrator speak over what happened, not over a silent talking face. Any failure means "no crop" / "not a head".
Needs opencv-python-headless 4 (the face finder that ships with it).
"""
import json
import sys


def faces_at(cap, finder, cv2, t):
    cap.set(cv2.CAP_PROP_POS_MSEC, t * 1000)
    ok, f = cap.read()
    if not ok:
        return None, None
    h, w = f.shape[:2]
    small = cv2.resize(cv2.cvtColor(f, cv2.COLOR_BGR2GRAY), (640, max(2, int(640 * h / w))))
    k = w / 640
    found = finder.detectMultiScale(small, 1.1, 6, minSize=(36, 36))
    return (w, h), [tuple(float(v) * k for v in r) for r in found]


def median(v):
    v = sorted(v)
    return v[len(v) // 2]


def crop_from(size, boxes, samples):
    """The close frame around the biggest face, when it is there in most samples and big enough; None otherwise."""
    w, h = size
    if len(boxes) < max(2, samples * 0.6):
        return None
    cx = median([b[0] + b[2] / 2 for b in boxes])
    top = median([b[1] for b in boxes])
    fh = median([b[3] for b in boxes])
    if fh < 0.14 * h or fh > 0.6 * h:
        return None
    bottom = min(h, top + 1.27 * fh)
    height = min(bottom, 1.75 * fh)
    width = min(w, max(1.3 * height, 0.28 * w))
    x = min(max(0.0, cx - width / 2), w - width)
    return [round(x / w, 3), round((bottom - height) / h, 3), round(width / w, 3), round(height / h, 3)]


def main():
    out = {'crop': None} if sys.argv[1] == 'crop' else {'heads': [False] * len(json.loads(sys.argv[3]))}
    try:
        import cv2
        finder = cv2.CascadeClassifier(cv2.data.haarcascades + 'haarcascade_frontalface_default.xml')
        cap = cv2.VideoCapture(sys.argv[2])
        if sys.argv[1] == 'crop':
            a, b = float(sys.argv[3]), float(sys.argv[4])
            n, boxes, size = 9, [], None
            for i in range(n):
                s, found = faces_at(cap, finder, cv2, a + (b - a) * (i + 0.5) / n)
                size = s or size
                if found:
                    boxes.append(max(found, key=lambda r: r[2] * r[3]))
            if size:
                out['crop'] = crop_from(size, boxes, n)
        else:
            for k, (a, b) in enumerate(json.loads(sys.argv[3])):
                hits = 0
                for f in (0.2, 0.5, 0.8):
                    s, found = faces_at(cap, finder, cv2, a + (b - a) * f)
                    hits += bool(s and any(r[3] > 0.22 * s[1] for r in found))
                out['heads'][k] = hits >= 2
    except Exception as e:  # noqa: BLE001 - the package goes on without this help
        print(f'face finder not used: {e}', file=sys.stderr)
    print(json.dumps(out))


if __name__ == '__main__':
    main()
