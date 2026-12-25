"""3D yatra visuals for the NewsEdition package (v4). Everything is drawn in code:
a generic decorated rath (no party symbol, no real people), convoy cars, a generic
crowd of faceless figures, bunting, a stage for the Lucknow finale, and mini raths on the map.
"""
import math, random
import numpy as np
from PIL import Image, ImageDraw
F = None  # set by render4

SAFF = (245, 128, 18)
SAFF2 = (255, 160, 40)
GREEN = (24, 128, 62)
MAROON = (150, 18, 30)
GOLDC = (226, 172, 40)
LIGHT = (0.35, 0.8, -0.48)
_ln = math.sqrt(sum(v * v for v in LIGHT)); LIGHT = tuple(v / _ln for v in LIGHT)


class Cam:
    def __init__(self, cx, cy, f, D, yaw, pitch, tgt=(0.0, 0.0, 0.0)):
        self.cx, self.cy, self.f, self.D = cx, cy, f, D
        self.cyw, self.syw, self.cp, self.sp = math.cos(yaw), math.sin(yaw), math.cos(pitch), math.sin(pitch)
        self.t = tgt
        self.pos = (tgt[0] - D * self.cp * self.syw, tgt[1] + D * self.sp, tgt[2] - D * self.cp * self.cyw)

    def cs(self, p):
        X, Y, Z = p[0] - self.t[0], p[1] - self.t[1], p[2] - self.t[2]
        x1 = X * self.cyw - Z * self.syw; z1 = X * self.syw + Z * self.cyw
        y2 = Y * self.cp + z1 * self.sp; z2 = -Y * self.sp + z1 * self.cp
        return (x1, y2, z2 + self.D)

    def pr(self, c):
        return (self.cx + self.f * c[0] / c[2], self.cy - self.f * c[1] / c[2])

    def P(self, p):
        c = self.cs(p)
        return self.pr(c) + (c[2],)


class MapCam:
    """Wraps the map's existing projection function so the same meshes can be drawn on it."""
    def __init__(self, P, D, yaw, pitch):
        self._P = P
        cp, sp, cyw, syw = math.cos(pitch), math.sin(pitch), math.cos(yaw), math.sin(yaw)
        self.pos = (-D * cp * syw, D * sp, -D * cp * cyw)

    def P(self, p):
        return self._P(*p)


NEAR = 0.25


def clip_near(cpts):
    out = []
    n = len(cpts)
    for i in range(n):
        a, b = cpts[i], cpts[(i + 1) % n]
        ia, ib = a[2] >= NEAR, b[2] >= NEAR
        if ia:
            out.append(a)
        if ia != ib:
            u = (NEAR - a[2]) / (b[2] - a[2])
            out.append(tuple(a[k] + (b[k] - a[k]) * u for k in range(3)))
    return out


def shade(col, n, amb=0.55):
    if n is None:
        k = 0.9
    else:
        k = amb + (1 - amb) * max(0.0, n[0] * LIGHT[0] + n[1] * LIGHT[1] + n[2] * LIGHT[2])
    return tuple(min(255, int(c * k)) for c in col)


def box(x0, x1, y0, y1, z0, z1, col):
    v = lambda x, y, z: (x, y, z)
    return [
        ([v(x0, y0, z0), v(x0, y1, z0), v(x1, y1, z0), v(x1, y0, z0)], col, (0, 0, -1)),
        ([v(x1, y0, z1), v(x1, y1, z1), v(x0, y1, z1), v(x0, y0, z1)], col, (0, 0, 1)),
        ([v(x0, y0, z1), v(x0, y1, z1), v(x0, y1, z0), v(x0, y0, z0)], col, (-1, 0, 0)),
        ([v(x1, y0, z0), v(x1, y1, z0), v(x1, y1, z1), v(x1, y0, z1)], col, (1, 0, 0)),
        ([v(x0, y1, z0), v(x0, y1, z1), v(x1, y1, z1), v(x1, y1, z0)], col, (0, 1, 0)),
        ([v(x0, y0, z0), v(x1, y0, z0), v(x1, y0, z1), v(x0, y0, z1)], col, (0, -1, 0)),
    ]


def disc(cx, cy, z, r, col, nz, k=10):
    pts = [(cx + r * math.cos(2 * math.pi * i / k), cy + r * math.sin(2 * math.pi * i / k), z) for i in range(k)]
    return (pts, col, (0, 0, nz))


def rath_mesh(t, flags=True):
    """Generic decorated yatra rath, front facing +X. Returns faces in local coords."""
    F = []
    F += box(-1.3, 1.36, 0.16, 0.32, -0.5, 0.5, (38, 38, 44))           # chassis
    F += box(-1.3, 0.75, 0.32, 1.05, -0.48, 0.48, SAFF)                   # body
    F += box(0.75, 1.36, 0.32, 0.95, -0.46, 0.46, (236, 236, 236))         # cabin
    F.append(([(1.362, 0.58, -0.38), (1.362, 0.90, -0.38), (1.362, 0.90, 0.38), (1.362, 0.58, 0.38)], (30, 52, 88), (1, 0, 0)))
    for zs in (-1, 1):
        z = zs * 0.462
        F.append(([(0.84, 0.62, z), (0.84, 0.88, z), (1.24, 0.88, z), (1.24, 0.62, z)][::(-zs)], (34, 58, 96), (0, 0, zs)))
        zz = zs * 0.482
        F.append(([(-1.29, 0.36, zz), (-1.29, 0.46, zz), (0.74, 0.46, zz), (0.74, 0.36, zz)][::(-zs)], GREEN, (0, 0, zs)))
    # headlights
    for zz in (-0.32, 0.32):
        F.append(([(1.365, 0.40, zz - 0.07), (1.365, 0.48, zz - 0.07), (1.365, 0.48, zz + 0.07), (1.365, 0.40, zz + 0.07)], (255, 244, 200), (1, 0, 0)))
    F += box(-1.26, 0.72, 1.05, 1.12, -0.52, 0.52, GOLDC)                 # deck
    for x in (-1.08, 0.5):
        for z in (-0.40, 0.40):
            F += box(x - 0.035, x + 0.035, 1.12, 1.74, z - 0.035, z + 0.035, GOLDC)
    F += box(-1.18, 0.6, 1.74, 1.82, -0.48, 0.48, MAROON)                 # canopy
    ap = (-0.29, 2.22, 0.0)
    c = [(-1.18, 1.82, -0.48), (0.6, 1.82, -0.48), (0.6, 1.82, 0.48), (-1.18, 1.82, 0.48)]
    for i in range(4):
        a_, b_ = c[i], c[(i + 1) % 4]
        mx, mz = (a_[0] + b_[0]) / 2 + 0.29, (a_[2] + b_[2]) / 2
        L = math.hypot(mx, mz) or 1
        F.append(([a_, b_, ap], SAFF2, (mx / L * 0.8, 0.6, mz / L * 0.8)))
    for x in (-0.85, -0.1, 1.02):
        for zs in (-1, 1):
            F.append(disc(x, 0.2, zs * 0.505, 0.2, (22, 22, 26), zs))
            F.append(disc(x, 0.2, zs * 0.51, 0.08, (150, 150, 160), zs, 8))
    if flags:
        for (x, z) in ((-1.18, -0.48), (0.6, -0.48), (-1.18, 0.48), (0.6, 0.48)):
            F.append(([(x, 1.82, z), (x, 2.55, z), (x + 0.02, 2.55, z), (x + 0.02, 1.82, z)], (210, 210, 210), None))
            pts = []
            N = 6
            ph = x * 3 + z * 5
            for i in range(N + 1):
                u = i / N
                pts.append((x - u * 0.42, 2.52 + 0.04 * math.sin(t * 7 + ph + u * 4) * u, z + 0.07 * math.sin(t * 6 + ph + u * 5) * u))
            for i in range(N, -1, -1):
                u = i / N
                pts.append((x - u * 0.42, 2.26 + 0.04 * math.sin(t * 7 + ph + u * 4) * u, z + 0.07 * math.sin(t * 6 + ph + u * 5) * u))
            F.append((pts, SAFF if (x < 0) else (255, 255, 255), None))
    return F


def car_mesh(t, col=(238, 238, 240)):
    F = []
    F += box(-0.8, 0.82, 0.16, 0.66, -0.38, 0.38, col)
    F += box(-0.62, 0.36, 0.66, 0.98, -0.35, 0.35, col)
    F.append(([(0.362, 0.69, -0.3), (0.362, 0.95, -0.3), (0.362, 0.95, 0.3), (0.362, 0.69, 0.3)], (30, 46, 70), (1, 0, 0)))
    for zs in (-1, 1):
        z = zs * 0.352
        F.append(([(-0.55, 0.70, z), (-0.55, 0.94, z), (0.30, 0.94, z), (0.30, 0.70, z)][::(-zs)], (34, 52, 80), (0, 0, zs)))
    for x in (-0.5, 0.52):
        for zs in (-1, 1):
            F.append(disc(x, 0.16, zs * 0.385, 0.16, (22, 22, 26), zs))
    for zz in (-0.26, 0.26):
        F.append(([(0.822, 0.42, zz - 0.06), (0.822, 0.5, zz - 0.06), (0.822, 0.5, zz + 0.06), (0.822, 0.42, zz + 0.06)], (255, 244, 200), (1, 0, 0)))
    x, z = 0.78, -0.3
    F.append(([(x, 0.66, z), (x, 1.15, z), (x + 0.02, 1.15, z), (x + 0.02, 0.66, z)], (200, 200, 200), None))
    F.append(([(x, 1.14, z), (x - 0.28, 1.12 + 0.03 * math.sin(t * 8), z + 0.04 * math.sin(t * 7)), (x - 0.28, 0.96 + 0.03 * math.sin(t * 8), z + 0.04 * math.sin(t * 7)), (x, 0.98, z)], SAFF, None))
    return F


def place(faces, k, th, pos):
    c, s = math.cos(th), math.sin(th)
    out = []
    for pts, col, n in faces:
        P = [(pos[0] + k * (x * c - z * s), pos[1] + k * y, pos[2] + k * (x * s + z * c)) for x, y, z in pts]
        N = None if n is None else (n[0] * c - n[2] * s, n[1], n[0] * s + n[2] * c)
        out.append((P, col, N))
    return out


def project_faces(cam, faces, cull=True, clip=True, alpha=255):
    """Return drawable items (depth, kind, data)."""
    items = []
    C = cam.pos
    for pts, col, n in faces:
        if cull and n is not None:
            m = [sum(p[i] for p in pts) / len(pts) for i in range(3)]
            if n[0] * (C[0] - m[0]) + n[1] * (C[1] - m[1]) + n[2] * (C[2] - m[2]) <= 0:
                continue
        if clip and hasattr(cam, 'cs'):
            cp = [cam.cs(p) for p in pts]
            if all(c[2] < NEAR for c in cp):
                continue
            if any(c[2] < NEAR for c in cp):
                cp = clip_near(cp)
                if len(cp) < 3:
                    continue
            sp = [cam.pr(c) for c in cp]
            dep = sum(c[2] for c in cp) / len(cp)
        else:
            pp = [cam.P(p) for p in pts]
            sp = [q[:2] for q in pp]
            dep = sum(q[2] for q in pp) / len(pp)
        items.append((dep, 'poly', (sp, shade(col, n) + (alpha,))))
    return items


def draw_items(d, items):
    items.sort(key=lambda it: -it[0])
    for dep, kind, data in items:
        if kind == 'poly':
            sp, col = data
            d.polygon(sp, fill=col)
        elif kind == 'person':
            draw_person(d, *data)
        elif kind == 'line':
            pts, col, w = data
            d.line(pts, fill=col, width=w)
        elif kind == 'dot':
            (x, y), r, col = data
            d.ellipse((x - r, y - r, x + r, y + r), fill=col)
        elif kind == 'fn':
            data()


SKIN = [(198, 140, 100), (170, 112, 78), (214, 160, 118), (150, 98, 66)]
CLOTH = [(250, 250, 248), (245, 128, 18), (24, 128, 62), (60, 90, 170), (220, 70, 110), (250, 250, 248), (240, 200, 60), (120, 60, 140)]


def draw_person(d, base, head, w, col, skin, wave, flag, t, ph, back=False):
    bx, by = base; hx, hy = head
    hgt = by - hy
    r = hgt * 0.085
    sh_y = hy + r * 2.2
    d.rounded_rectangle((bx - w * 0.5, sh_y, bx + w * 0.5, by), radius=max(1, int(w * 0.35)), fill=col)
    d.ellipse((hx - r, hy, hx + r, hy + 2 * r), fill=(26, 24, 26) if back else skin)
    if not back:
        d.chord((hx - r, hy - r * 0.15, hx + r, hy + r * 1.1), 180, 360, fill=(26, 24, 26))
    if wave:
        ang = -1.9 + 0.45 * math.sin(t * 6 + ph)
        L = hgt * 0.42
        sx = bx + w * 0.42
        ex, ey = sx + L * math.cos(ang) * 0.5, sh_y + L * math.sin(ang)
        d.line((sx, sh_y + r * 0.5, ex, ey), fill=col if not back else col, width=max(1, int(w * 0.22)))
        d.ellipse((ex - r * 0.45, ey - r * 0.45, ex + r * 0.45, ey + r * 0.45), fill=skin if not back else (26, 24, 26))
        if flag:
            fw = hgt * 0.22
            wv = 0.15 * math.sin(t * 9 + ph)
            d.line((ex, ey, ex, ey - fw * 1.1), fill=(210, 210, 210), width=max(1, int(w * 0.06)))
            d.polygon([(ex, ey - fw * 1.1), (ex + fw, ey - fw * (1.0 + wv)), (ex + fw, ey - fw * (0.45 + wv)), (ex, ey - fw * 0.55)], fill=SAFF)


def crowd(seed, n, xr, zr):
    rnd = random.Random(seed)
    out = []
    for i in range(n):
        out.append((rnd.uniform(*xr), rnd.uniform(*zr), rnd.uniform(1.55, 1.8), rnd.choice(CLOTH), rnd.choice(SKIN),
                    rnd.random() < 0.55, rnd.random() < 0.45, rnd.uniform(0, 6.28)))
    return out


def person_items(cam, people, xoff, span, t, back=False, dim=1.0):
    items = []
    for (x, z, h, col, skin, wave, flag, ph) in people:
        if span:
            x = (x + xoff + span / 2) % span - span / 2
        bob = 0.03 * math.sin(t * 5 + ph) if wave else 0
        b = cam.cs((x, bob, z)); hd = cam.cs((x, h + bob, z))
        if b[2] < 0.6:
            continue
        bs, hs = cam.pr(b), cam.pr(hd)
        if bs[1] - hs[1] < 3:
            continue
        w = cam.f * 0.42 / b[2]
        c = tuple(int(v * dim) for v in col)
        s_ = tuple(int(v * dim) for v in skin)
        items.append((b[2], 'person', (bs, hs, w, c, s_, wave, flag, t, ph, back)))
    return items


# ---------------------------------------------------------------- street scene
_sky = {}


def sky(W, H, top, mid, hor, hy):
    key = (W, H, top, hor, int(hy))
    if key not in _sky:
        y = np.arange(H, dtype=np.float32)[:, None]
        u = np.clip(y / max(1, hy), 0, 1)
        a = np.array(top, np.float32); b = np.array(mid, np.float32); c = np.array(hor, np.float32)
        col = np.where(u[..., None] < 0.6, a + (b - a) * (u[..., None] / 0.6), b + (c - b) * ((u[..., None] - 0.6) / 0.4))
        img = np.repeat(col, W, axis=1).astype(np.uint8)
        _sky[key] = Image.fromarray(img, 'RGB')
    return _sky[key]


class Yatra3D:
    def banner_tex(self, txt, sub, w=900, h=230, bg=(150, 18, 30)):
        key = ('ban', txt, sub, w, h)
        if not hasattr(self, '_bt'):
            self._bt = {}
        if key not in self._bt:
            im = Image.new('RGBA', (w, h), bg + (255,))
            d = ImageDraw.Draw(im)
            d.rectangle((0, 0, w - 1, h - 1), outline=(245, 190, 60, 255), width=10)
            d.rectangle((0, h - 34, w, h - 18), fill=GREEN + (255,))
            f = F('n9', h * 0.42)
            while d.textlength(txt, font=f) > w * 0.9:
                f = F('n9', f.size - 4)
            d.text((w / 2, h * 0.38), txt, font=f, fill=(255, 255, 255, 255), anchor='mm')
            if sub:
                d.text((w / 2, h * 0.70), sub, font=F('h', h * 0.2), fill=(255, 220, 120, 255), anchor='mm')
            self._bt[key] = im
        return self._bt[key]

    def rath_banners(self, cam, im, pos, th, k, t):
        """Paste the yatra banner on both sides of a rath (only sides that face the camera)."""
        tex = self.banner_tex('जन आशीर्वाद यात्रा', '', 900, 240)
        out = []
        for zs in (-1, 1):
            z = zs * 0.486
            loc = [(-1.22, 1.0, z), (0.66, 1.0, z), (0.66, 0.52, z), (-1.22, 0.52, z)]
            if zs > 0:
                loc = [(0.66, 1.0, z), (-1.22, 1.0, z), (-1.22, 0.52, z), (0.66, 0.52, z)]
            (P, _, N), = place([(loc, (0, 0, 0), (0, 0, zs))], k, th, pos)
            m = [sum(p[i] for p in P) / 4 for i in range(3)]
            C = cam.pos
            if N[0] * (C[0] - m[0]) + N[1] * (C[1] - m[1]) + N[2] * (C[2] - m[2]) <= 0:
                continue
            if hasattr(cam, 'cs'):
                cs = [cam.cs(p) for p in P]
                if min(c[2] for c in cs) < NEAR:
                    continue
                q = [cam.pr(c) for c in cs]
                dep = sum(c[2] for c in cs) / 4
            else:
                pp = [cam.P(p) for p in P]
                q = [p[:2] for p in pp]
                dep = sum(p[2] for p in pp) / 4
            out.append((dep - 0.001, 'fn', (lambda q=q: self.paste_quad(im, tex, q))))
        return out

    def rath_items(self, cam, im, pos, th, k, t, banners=True):
        faces = place(rath_mesh(t), k, th, pos)
        items = project_faces(cam, faces)
        if banners:
            items += self.rath_banners(cam, im, pos, th, k, t)
        # blinking bulbs along deck edge
        for i in range(14):
            u = i / 13
            on = (int(t * 6) + i) % 3 != 0
            for zs in (-1, 1):
                (P, _, _), = place([([(-1.26 + 1.98 * u, 1.09, zs * 0.53)], (0, 0, 0), None)], k, th, pos)
                if hasattr(cam, 'cs'):
                    c = cam.cs(P[0])
                    if c[2] < NEAR:
                        continue
                    sp = cam.pr(c); dep = c[2]
                    r = max(1.2, cam.f * 0.025 * k / c[2])
                else:
                    pp = cam.P(P[0]); sp = pp[:2]; dep = pp[2]
                    r = 1.6
                col = (255, 236, 150, 255) if on else (120, 90, 40, 255)
                items.append((dep - 0.01 * zs, 'dot', (sp, r, col)))
        return items

    def street_layer(self, t, a, b):
        """Full-frame 3D street: rath convoy through a crowd, at 2x then downscaled."""
        W, H, s, V = self.W, self.H, self.s, self.V
        SS = 2
        w2, h2 = W * SS, H * SS
        u = (t - a) / (b - a)
        if not V:
            cx, cy, f = w2 * 0.60, h2 * 0.62, 1900 * s * SS
            yaw = -0.95 + 0.42 * u
            D = 9.4 - 1.0 * u
        else:
            cx, cy, f = w2 * 0.5, h2 * 0.64, 1500 * s * SS
            yaw = -1.20 + 0.35 * u
            D = 10.0 - 0.9 * u
        pitch = 0.30 + 0.02 * math.sin(t * 0.9)
        cam = Cam(cx, cy, f, D, yaw, pitch, (0.2, 0.85, 0.0))
        im = sky(w2, h2, (14, 22, 52), (120, 52, 70), (255, 150, 60), max(10, int(cy - f * math.tan(pitch))) ).copy()
        d = ImageDraw.Draw(im, 'RGBA')
        v = 2.4
        xo = -v * (t - a)
        # sun glow
        sx, sy = cx - 0.55 * w2 if not V else cx - 0.25 * w2, cy - f * math.tan(pitch) - 40 * s * SS
        for i in range(6):
            r = (60 + i * 55) * s * SS
            d.ellipse((sx - r, sy - r, sx + r, sy + r), fill=(255, 200, 120, 26))
        items = []
        G = [((-40, 0, -14), (40, 0, -14), (40, 0, 60), (-40, 0, 60))]
        for pts in G:
            items += [(1e6, 'poly', p[2]) for p in project_faces(cam, [(list(pts), (56, 46, 44), (0, 1, 0))], cull=False)]
        road = [(-40, 0.001, -1.7), (40, 0.001, -1.7), (40, 0.001, 1.7), (-40, 0.001, 1.7)]
        items += [(9e5, 'poly', p[2]) for p in project_faces(cam, [(road, (62, 62, 70), (0, 1, 0))], cull=False)]
        for zz in (-1.62, 1.62):
            ln = [(-40, 0.002, zz - 0.04), (40, 0.002, zz - 0.04), (40, 0.002, zz + 0.04), (-40, 0.002, zz + 0.04)]
            items += [(8e5, 'poly', p[2]) for p in project_faces(cam, [(ln, (230, 230, 230), (0, 1, 0))], cull=False)]
        for i in range(-12, 13):
            x = ((i * 2.0 + xo) % 50) - 25
            ln = [(x, 0.003, -0.05), (x + 1.0, 0.003, -0.05), (x + 1.0, 0.003, 0.05), (x, 0.003, 0.05)]
            items += [(7e5, 'poly', p[2]) for p in project_faces(cam, [(ln, (240, 200, 60), (0, 1, 0))], cull=False)]
        # buildings on the far side
        rnd = random.Random(7)
        span = 60
        for i in range(22):
            bx = (i * 2.8 + xo * 0.98 + span / 2) % span - span / 2
            bw, bh, bd = rnd.uniform(1.8, 2.6), rnd.uniform(2.2, 5.5), rnd.uniform(1.5, 2.5)
            col = rnd.choice([(92, 70, 74), (110, 84, 70), (76, 66, 86), (120, 100, 84)])
            fs = box(bx, bx + bw, 0, bh, 7.0, 7.0 + bd, col)
            items += project_faces(cam, fs)
            for wy in np.arange(0.6, bh - 0.4, 0.75):
                for wx in np.arange(bx + 0.3, bx + bw - 0.3, 0.6):
                    lit = rnd.random() < 0.55
                    q = [(wx, wy, 6.99), (wx + 0.3, wy, 6.99), (wx + 0.3, wy + 0.4, 6.99), (wx, wy + 0.4, 6.99)]
                    items += project_faces(cam, [(q, (255, 210, 120) if lit else (60, 50, 60), (0, 0, -1))])
        # bunting across the road
        for i in range(-6, 7):
            bx = ((i * 4.5 + xo + 30) % 60) - 30
            pole_n, pole_f = (bx, 0, -2.3), (bx, 0, 2.6)
            for pz in (2.6,):
                items += project_faces(cam, box(bx - 0.04, bx + 0.04, 0, 3.3, pz - 0.04, pz + 0.04, (200, 200, 205)))
            N = 18
            prev = None
            cols = [SAFF, (255, 255, 255), GREEN]
            for j in range(N + 1):
                uu = j / N
                z = -2.3 + 4.9 * uu
                y = 3.25 - 0.55 * math.sin(math.pi * uu)
                c = cam.cs((bx, y, z))
                if c[2] < NEAR:
                    prev = None; continue
                p = cam.pr(c)
                if prev is not None:
                    items.append((c[2] + 0.01, 'line', ((prev, p), (230, 230, 230, 200), max(1, int(2 * SS * s)))))
                    tri = [cam.cs((bx, y - 0.02, z)), cam.cs((bx, y - 0.02, z - 0.2)), cam.cs((bx + 0.04 * math.sin(t * 5 + j), y - 0.32, z - 0.1))]
                    if min(q[2] for q in tri) > NEAR:
                        items.append((c[2], 'poly', ([cam.pr(q) for q in tri], cols[j % 3] + (255,))))
                prev = p
        # crowds both sides
        if not hasattr(self, '_crowd'):
            self._crowd = (crowd(11, 230, (-25, 25), (2.3, 5.2)), crowd(12, 45, (-25, 25), (-2.7, -2.1)))
        items += person_items(cam, self._crowd[0], xo, 50, t)
        items += person_items(cam, self._crowd[1], xo, 50, t)
        # convoy: rath + two cars behind
        bob = 0.012 * math.sin(t * 9)
        items += self.rath_items(cam, im, (0.0, bob, 0.0), 0.0, 1.0, t)
        items += project_faces(cam, place(car_mesh(t), 1.0, 0.0, (-3.4, 0.006 * math.sin(t * 8 + 1), 0.0)))
        items += project_faces(cam, place(car_mesh(t, (230, 230, 232)), 1.0, 0.0, (-5.6, 0.006 * math.sin(t * 8 + 2), 0.0)))
        draw_items(d, items)
        # marigold petals (screen space)
        rnd = random.Random(3)
        for i in range(70):
            px = rnd.uniform(0, w2); sp = rnd.uniform(60, 160) * s * SS; ph = rnd.uniform(0, 6.28)
            py = (rnd.uniform(0, h2) + sp * (t - a)) % h2
            px += 30 * s * SS * math.sin(t * 2 + ph)
            r = rnd.uniform(4, 9) * s * SS
            d.ellipse((px - r, py - r * 0.6, px + r, py + r * 0.6), fill=(255, 150 + int(60 * rnd.random()), 20, 230))
        return im.reduce(SS)

    # ---------------------------------------------------------------- Lucknow stage
    def stage_layer(self, t, a, b):
        W, H, s, V = self.W, self.H, self.s, self.V
        SS = 2
        w2, h2 = W * SS, H * SS
        u = (t - a) / (b - a)
        if not V:
            cx, cy, f = w2 * 0.5, h2 * 0.62, 1500 * s * SS
            D = 10.5 - 1.6 * u
        else:
            cx, cy, f = w2 * 0.5, h2 * 0.66, 1200 * s * SS
            D = 12.5 - 1.8 * u
        yaw = 0.10 * math.sin(t * 0.5) - 0.06
        pitch = 0.16
        cam = Cam(cx, cy, f, D, yaw, pitch, (0.0, 2.0, 4.0))
        im = sky(w2, h2, (6, 10, 26), (14, 22, 52), (40, 40, 80), max(10, int(cy - f * math.tan(pitch)))).copy()
        d = ImageDraw.Draw(im, 'RGBA')
        rnd = random.Random(5)
        for i in range(120):
            x, y = rnd.uniform(0, w2), rnd.uniform(0, h2 * 0.35)
            r = rnd.uniform(1, 2.5) * SS
            d.ellipse((x - r, y - r, x + r, y + r), fill=(255, 255, 255, int(80 + 100 * abs(math.sin(t * 2 + i)))))
        items = []
        items += [(1e6, 'poly', p[2]) for p in project_faces(cam, [([(-30, 0, -12), (30, 0, -12), (30, 0, 40), (-30, 0, 40)], (30, 30, 42), (0, 1, 0))], cull=False)]
        items += project_faces(cam, box(-4.2, 4.2, 0, 0.9, 6.0, 8.0, (36, 36, 48)))
        items += project_faces(cam, [([(-4.2, 0.9, 5.99), (4.2, 0.9, 5.99), (4.2, 0.78, 5.99), (-4.2, 0.78, 5.99)], (255, 190, 70), (0, 0, -1))])
        for x in (-4.4, 4.4):
            items += project_faces(cam, box(x - 0.12, x + 0.12, 0, 4.4, 7.2, 7.44, (150, 150, 160)))
        items += project_faces(cam, box(-4.4, 4.4, 4.3, 4.5, 7.2, 7.44, (150, 150, 160)))
        bd = [cam.cs(p) for p in [(-3.9, 4.15, 7.6), (3.9, 4.15, 7.6), (3.9, 1.0, 7.6), (-3.9, 1.0, 7.6)]]
        tex = self.banner_tex('जन आशीर्वाद यात्रा', 'समापन  •  लखनऊ  •  7 जनवरी', 1300, 520)
        if min(c[2] for c in bd) > NEAR:
            q = [cam.pr(c) for c in bd]
            items.append((sum(c[2] for c in bd) / 4, 'fn', (lambda q=q: self.paste_quad(im, tex, q))))
        for xs in (-1, 1):
            sc = [cam.cs(p) for p in [(xs * 4.9, 3.6, 7.0), (xs * 6.6, 3.6, 7.0), (xs * 6.6, 1.2, 7.0), (xs * 4.9, 1.2, 7.0)]]
            if min(c[2] for c in sc) > NEAR:
                q = [cam.pr(c) for c in sc]
                glow = int(170 + 60 * math.sin(t * 3 + xs))
                items.append((sum(c[2] for c in sc) / 4, 'poly', (q, (255, 120, 30, glow))))
        # parked raths either side of the stage
        items += self.rath_items(cam, im, (-4.3, 0, 4.7), -0.35, 1.0, t)
        items += self.rath_items(cam, im, (4.3, 0, 4.7), math.pi + 0.35, 1.0, t)
        if not hasattr(self, '_crowd2'):
            self._crowd2 = [c[:6] + (c[6] and random.Random(i).random() < 0.25,) + c[7:] for i, c in enumerate(crowd(21, 220, (-7.0, 7.0), (0.0, 3.7)))]
        items += person_items(cam, self._crowd2, 0, 0, t, back=True, dim=0.55)
        draw_items(d, items)
        # moving light beams from the truss
        for i, xs in enumerate((-3.6, -1.2, 1.2, 3.6)):
            top = cam.P((xs, 4.4, 7.3))
            ang = 0.5 * math.sin(t * 1.3 + i * 1.7)
            ex = top[0] + math.sin(ang) * h2 * 0.9
            ey = top[1] + math.cos(ang) * h2 * 0.9
            wv = 70 * s * SS
            d.polygon([top[:2], (ex - wv, ey), (ex + wv, ey)], fill=(255, 230, 170, 22))
        return im.reduce(SS)

    # ---------------------------------------------------------------- mini raths on the map
    def map_raths(self, d, P, D, yaw, pitch, hgt, t, al, cities, lko, to3):
        if t < 38.6:
            return
        mc = MapCam(P, D, yaw, pitch)
        LX, LZ = to3(*lko)
        items = []
        ur = min(1.0, max(0.0, (t - 38.6) / 6.4))
        ur = ur * ur * (3 - 2 * ur)
        for k, (lon, lat, nm, g, ts) in cities.items():
            X0, Z0 = to3(lon, lat)
            uu = 0.04 + 0.86 * ur
            X = X0 + (LX - X0) * uu; Z = Z0 + (LZ - Z0) * uu
            Y = hgt + 0.35 * math.sin(math.pi * uu)
            dY = 0.35 * math.pi * math.cos(math.pi * uu)
            th = math.atan2(LZ - Z0, LX - X0)
            items += project_faces(mc, place(rath_mesh(t, flags=True), 0.065, th, (X, Y + 0.01, Z)), clip=False, alpha=int(255 * al))
        draw_items(d, items)
