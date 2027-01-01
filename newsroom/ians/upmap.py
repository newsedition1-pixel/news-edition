#!/usr/bin/env python3
"""A moving 3D map of Uttar Pradesh for the UP bulletin (1 Jan 2027): the state raised like a slab on a grid, turning slowly,
with a pin on the story's district and its name. Drawn here from the state's outline (package/geo/up.json) and district
headquarters (DISTRICTS below), so no map service, picture or footage of anyone else is used.

  frames(dirpath, w, h, n, fps, place='', intro=False) writes n transparent PNGs 0000.png … for ffmpeg (-framerate fps).
  locate(place) -> (lon, lat, name) or None: the district in a place line such as "मुरादाबाद, उत्तर प्रदेश".
"""
import json
import math
import os
import re

from PIL import Image, ImageDraw

HERE = os.path.dirname(os.path.abspath(__file__))
GEO = os.path.join(HERE, '..', 'package', 'geo')

# District headquarters (longitude, latitude), by the Hindi names used in agency text; spelling variants point to one place.
DISTRICTS = {
    'आगरा': (78.01, 27.18), 'अलीगढ़': (78.08, 27.88), 'प्रयागराज': (81.85, 25.44), 'इलाहाबाद': (81.85, 25.44),
    'अंबेडकर नगर': (82.54, 26.43), 'अमेठी': (81.81, 26.15), 'अमरोहा': (78.47, 28.90), 'औरैया': (79.51, 26.47),
    'अयोध्या': (82.20, 26.79), 'फैजाबाद': (82.13, 26.78), 'आजमगढ़': (83.18, 26.07), 'बागपत': (77.22, 28.94),
    'बहराइच': (81.60, 27.57), 'बलिया': (84.15, 25.76), 'बलरामपुर': (82.18, 27.43), 'बांदा': (80.33, 25.48),
    'बाराबंकी': (81.19, 26.93), 'बरेली': (79.43, 28.37), 'बस्ती': (82.73, 26.80), 'भदोही': (82.57, 25.40),
    'बिजनौर': (78.14, 29.37), 'बदायूं': (79.12, 28.03), 'बुलंदशहर': (77.85, 28.41), 'चंदौली': (83.27, 25.26),
    'चित्रकूट': (80.90, 25.20), 'देवरिया': (83.78, 26.50), 'एटा': (78.66, 27.56), 'इटावा': (79.02, 26.78),
    'फर्रुखाबाद': (79.58, 27.39), 'फतेहपुर': (80.81, 25.93), 'फिरोजाबाद': (78.40, 27.15), 'नोएडा': (77.39, 28.54),
    'गौतम बुद्ध नगर': (77.39, 28.54), 'ग्रेटर नोएडा': (77.50, 28.47), 'गाजियाबाद': (77.45, 28.67), 'गाजीपुर': (83.58, 25.58),
    'गोंडा': (81.96, 27.13), 'गोरखपुर': (83.37, 26.76), 'हमीरपुर': (80.15, 25.95), 'हापुड़': (77.78, 28.73),
    'हरदोई': (80.13, 27.40), 'हाथरस': (78.05, 27.60), 'जालौन': (79.45, 25.99), 'उरई': (79.45, 25.99),
    'जौनपुर': (82.69, 25.75), 'झांसी': (78.57, 25.45), 'कन्नौज': (79.92, 27.06), 'कानपुर': (80.33, 26.45),
    'कासगंज': (78.65, 27.81), 'कौशांबी': (81.38, 25.53), 'कुशीनगर': (83.89, 26.74), 'लखीमपुर खीरी': (80.78, 27.95),
    'लखीमपुर': (80.78, 27.95), 'ललितपुर': (78.41, 24.69), 'लखनऊ': (80.95, 26.85), 'महाराजगंज': (83.56, 27.14),
    'महोबा': (79.87, 25.29), 'मैनपुरी': (79.02, 27.23), 'मथुरा': (77.67, 27.49), 'वृंदावन': (77.70, 27.58),
    'मऊ': (83.56, 25.94), 'मेरठ': (77.71, 28.98), 'मिर्जापुर': (82.57, 25.15), 'मुरादाबाद': (78.77, 28.84),
    'मुजफ्फरनगर': (77.70, 29.47), 'पीलीभीत': (79.80, 28.63), 'प्रतापगढ़': (81.95, 25.90), 'रायबरेली': (81.23, 26.23),
    'रामपुर': (79.03, 28.80), 'सहारनपुर': (77.55, 29.96), 'संभल': (78.57, 28.58), 'संत कबीर नगर': (83.03, 26.77),
    'शाहजहांपुर': (79.91, 27.88), 'शामली': (77.31, 29.45), 'श्रावस्ती': (82.05, 27.51), 'सिद्धार्थनगर': (83.08, 27.25),
    'सीतापुर': (80.68, 27.57), 'सोनभद्र': (83.07, 24.69), 'सुल्तानपुर': (82.07, 26.26), 'उन्नाव': (80.49, 26.55),
    'वाराणसी': (82.97, 25.32), 'काशी': (82.97, 25.32), 'नैमिषारण्य': (80.48, 27.35),
}


def _plain(s):
    """Hindi text with nukta and common spelling variants folded, so गाज़ियाबाद finds गाजियाबाद."""
    s = s.replace('\u093c', '')
    return re.sub(r'\s+', ' ', s).strip()


_FOLDED = {_plain(k): (k, v) for k, v in DISTRICTS.items()}


def locate(place):
    """(lon, lat, district) for the first district named in a place line, or None."""
    text = _plain(place or '')
    best = None
    for key, (name, (lon, lat)) in _FOLDED.items():
        i = text.find(key)
        if i >= 0 and (best is None or i < best[0] or (i == best[0] and len(key) > len(best[1]))):
            best = (i, key, (lon, lat, name))
    return best[2] if best else None


def _ring():
    g = json.load(open(os.path.join(GEO, 'up.json')))
    return g['coordinates'][0][::5]


def _cities():
    try:
        rows = json.load(open(os.path.join(GEO, 'india_cities.json')))
        return [(r[3], r[2]) for r in rows if r[1] == 'Uttar Pradesh']
    except Exception:
        return []


def _font(size):
    from render4 import F  # noqa: PLC0415 (the package renderer's fonts, same as the bulletin's)
    return F('h', size)


def frames(dirpath, w, h, n, fps, place='', intro=False, accent=(225, 30, 50), gold=(255, 196, 40)):
    """Writes n frames of the map turning, with the district in `place` pinned (if found)."""
    os.makedirs(dirpath, exist_ok=True)
    ring = _ring()
    lons = [p[0] for p in ring]
    lats = [p[1] for p in ring]
    lc, tc = (min(lons) + max(lons)) / 2, (min(lats) + max(lats)) / 2
    kx = math.cos(math.radians(27))
    S = 2.0 / ((max(lons) - min(lons)) * kx)

    def to3(lon, lat):
        return ((lon - lc) * kx * S, (lat - tc) * S)

    pts = [to3(a, b) for a, b in ring]
    cities = [to3(a, b) for a, b in _cities()]
    pin = locate(place)
    pin3 = to3(pin[0], pin[1]) if pin else None
    cx, cy = w / 2, h * (0.5 if intro else 0.54)
    f = min(w * 1.0, h * 1.3) if intro else min(w * 1.42, h * 1.8)
    lab_font = _font(max(22, int(h * 0.06)))
    for k in range(n):
        t = k / fps
        a = min(1.0, t / 1.4) if intro else 1.0
        e = 1 - (1 - a) ** 3
        pitch = 0.25 + 0.6 * e if intro else 0.82
        yaw = -0.28 + 0.05 * t if intro else -0.16 + 0.32 * math.sin(0.11 * t + 0.6)
        D = 3.9 - 0.6 * e if intro else 3.25
        cyw, syw, cp, sp = math.cos(yaw), math.sin(yaw), math.cos(pitch), math.sin(pitch)

        def P(X, Y, Z):
            x1 = X * cyw - Z * syw
            z1 = X * syw + Z * cyw
            y2 = Y * cp + z1 * sp
            z2 = -Y * sp + z1 * cp + D
            return (cx + f * x1 / z2, cy - f * y2 / z2, z2)

        img = Image.new('RGBA', (w, h), (0, 0, 0, 0))
        d = ImageDraw.Draw(img)
        al = int(255 * min(1.0, t / 0.5 + (0 if intro else 1)))
        # grid floor
        for i in range(-7, 8):
            v = i * 0.25
            for p1, p2 in ((P(v, -0.02, -1.6), P(v, -0.02, 1.6)), (P(-1.6, -0.02, v), P(1.6, -0.02, v))):
                d.line((p1[:2], p2[:2]), fill=(110, 150, 240, int(38 * al / 255)), width=1)
        hgt = 0.14
        top = [P(X, hgt, Z) for X, Z in pts]
        bot = [P(X, 0, Z) for X, Z in pts]
        quads = []
        for i in range(len(pts)):
            j = (i + 1) % len(pts)
            ex, ez = pts[j][0] - pts[i][0], pts[j][1] - pts[i][1]
            L = math.hypot(ex, ez) or 1
            light = 0.5 + 0.5 * max(0.0, (-(ez / L) * 0.5 + (ex / L) * 0.85))
            quads.append(((top[i][2] + top[j][2]) / 2, light, (top[i][:2], top[j][:2], bot[j][:2], bot[i][:2])))
        quads.sort(key=lambda q: -q[0])
        for _, lg, q in quads:
            d.polygon(q, fill=(int(24 * lg + 8), int(46 * lg + 12), int(108 * lg + 22), al))
        tp = [p[:2] for p in top]
        d.polygon(tp, fill=(28, 62, 126, al))
        # city dots for texture
        for X, Z in cities:
            q = P(X, hgt, Z)
            d.ellipse((q[0] - 2.5, q[1] - 2.5, q[0] + 2.5, q[1] + 2.5), fill=(170, 200, 255, int(120 * al / 255)))
        d.line(tp + [tp[0]], fill=accent + (int(70 * al / 255),), width=9)
        d.line(tp + [tp[0]], fill=(255, 120, 130, al), width=3)
        if pin3 and (not intro):
            X, Z = pin3
            grow = min(1.0, t / 0.8)
            base = P(X, hgt, Z)
            tip = P(X, hgt + 0.32 * grow, Z)
            for r0 in (0.0, 0.5):
                ph = ((t * 0.9 + r0) % 1.0)
                rr = 8 + 46 * ph
                d.ellipse((base[0] - rr, base[1] - rr * 0.45, base[0] + rr, base[1] + rr * 0.45),
                          outline=gold + (int(230 * (1 - ph)),), width=3)
            d.ellipse((base[0] - 7, base[1] - 4, base[0] + 7, base[1] + 4), fill=gold + (255,))
            d.line((base[:2], tip[:2]), fill=(255, 255, 255, 235), width=4)
            d.ellipse((tip[0] - 11, tip[1] - 11, tip[0] + 11, tip[1] + 11), fill=accent + (255,), outline=(255, 255, 255, 255), width=3)
            if grow >= 1:
                name = pin[2]
                bw = d.textlength(name, font=lab_font) + 34
                bh = lab_font.size * 1.55
                x0 = min(max(8, tip[0] - bw / 2), w - bw - 8)
                y0 = max(6, tip[1] - bh - 18)
                d.rounded_rectangle((x0, y0, x0 + bw, y0 + bh), 8, fill=(255, 255, 255, 240))
                d.text((x0 + bw / 2, y0 + bh / 2), name, font=lab_font, fill=(12, 22, 48), anchor='mm')
        img.save(os.path.join(dirpath, f'{k:04d}.png'))
    return pin
