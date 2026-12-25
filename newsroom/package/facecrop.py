#!/usr/bin/env python3
"""facecrop.py in.jpg out.png: crops a person's photo to a 5:6 portrait around the largest face (OpenCV's frontal
face detector). Exits 2 when no clear face is found, so the package shows no photo rather than a body without a face."""
import sys
import cv2
from PIL import Image

src, dst = sys.argv[1], sys.argv[2]
img = cv2.imread(src)
if img is None:
    sys.exit(2)
h, w = img.shape[:2]
gray = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)
ms = (max(40, w // 25), max(40, w // 25))
faces = ()
for name in ('haarcascade_frontalface_default.xml', 'haarcascade_profileface.xml'):
    det = cv2.CascadeClassifier(cv2.data.haarcascades + name)
    for g in (gray, cv2.equalizeHist(gray)):
        faces = det.detectMultiScale(g, scaleFactor=1.08, minNeighbors=5, minSize=ms)
        if len(faces):
            break
    if len(faces):
        break
if len(faces) == 0:
    sys.exit(2)
x, y, fw, fh = max(faces, key=lambda f: f[2] * f[3])
# A head-and-shoulders frame: the face about 40% of the width, a little above the middle.
cw = min(w, int(fw * 2.5))
ch = min(h, int(cw * 6 / 5))
cw = min(cw, int(ch * 5 / 6))
cx, cy = x + fw / 2, y + fh / 2
x0 = int(min(max(0, cx - cw / 2), w - cw))
y0 = int(min(max(0, cy - ch * 0.40), h - ch))
if cw < 160:
    sys.exit(2)
Image.open(src).convert('RGB').crop((x0, y0, x0 + cw, y0 + ch)).save(dst)
print(f'face {fw}x{fh} at {x},{y}; crop {cw}x{ch} at {x0},{y0}')
