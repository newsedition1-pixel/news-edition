"""
The cover and back page keep the owner's own artwork from the November 2026 issue (owner 29 Dec 2026: "cover and back pages photo
to same hi rakhna jo Phle rakhe the"). Only the issue line changes each month: the "NOVEMBER 2026" line on the cover and the
"VOL. 01 | NOVEMBER 2026" line on the back are painted over with the sky colour around them and written again for the new month,
in Open Sans, at the same size, spacing and right edge.
"""
from __future__ import annotations

from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFont

HERE = Path(__file__).parent
FONT = HERE / 'fonts' / 'OpenSans-400.ttf'

# Measured on the November artwork (2551 x 3579 px, 300 dpi): text box (x0, y0, x1, y1) and the original words in it.
COVER_LINE = {'box': (2020, 488, 2402, 534), 'cap_top': 495, 'cap': 33, 'right': 2392, 'old': 'NOVEMBER 2026', 'old_w': 361}
BACK_LINE = {'box': (1772, 306, 2428, 368), 'cap_top': 316 + 3, 'cap': 33, 'right': 2418, 'old': 'VOL. 01 | NOVEMBER 2026', 'old_w': 634}


def _repaint(arr: np.ndarray, box: tuple[int, int, int, int]) -> None:
    """Fill the box column by column, blending the sky just above it into the sky just below it."""
    x0, y0, x1, y1 = box
    top = arr[y0 - 8:y0 - 3, x0:x1].mean(axis=0)
    bot = arr[y1 + 3:y1 + 8, x0:x1].mean(axis=0)
    h = y1 - y0
    t = np.linspace(0, 1, h)[:, None, None]
    arr[y0:y1, x0:x1] = (top[None] * (1 - t) + bot[None] * t)


def _write(img: Image.Image, spec: dict, text: str) -> None:
    size = round(spec['cap'] / 0.714)  # Open Sans cap height is 0.714 em
    font = ImageFont.truetype(str(FONT), size)
    d = ImageDraw.Draw(img)
    natural = d.textlength(spec['old'], font=font)
    track = (spec['old_w'] - natural) / max(1, len(spec['old']) - 1)
    widths = [d.textlength(ch, font=font) for ch in text]
    total = sum(widths) + track * (len(text) - 1)
    x = spec['right'] - total
    # Place the caps so their top sits where the old caps did.
    asc_offset = font.getbbox('N')[1]
    y = spec['cap_top'] - asc_offset
    for ch, w in zip(text, widths):
        d.text((x, y), ch, font=font, fill=(255, 255, 255))
        x += w + track


def make_covers(label: str, out_dir: Path, volume: str = 'VOL. 01') -> tuple[Path, Path]:
    """label like 'December 2026'. Returns paths of the cover and back JPEGs."""
    out_dir.mkdir(parents=True, exist_ok=True)
    month = label.upper()
    paths = []
    for name, spec, text in (('cover', COVER_LINE, month), ('back', BACK_LINE, f'{volume.upper()} | {month}')):
        img = Image.open(HERE / 'assets' / f'{name}-base.jpg').convert('RGB')
        if spec['old'] != text:
            arr = np.asarray(img).astype(float)
            _repaint(arr, spec['box'])
            img = Image.fromarray(arr.clip(0, 255).astype('uint8'))
            _write(img, spec, text)
        p = out_dir / f'{name}.jpg'
        img.save(p, 'JPEG', quality=93, dpi=(300, 300))
        paths.append(p)
    return paths[0], paths[1]


if __name__ == '__main__':
    import sys
    print(make_covers(sys.argv[1] if len(sys.argv) > 1 else 'December 2026', Path(sys.argv[2] if len(sys.argv) > 2 else 'out')))
