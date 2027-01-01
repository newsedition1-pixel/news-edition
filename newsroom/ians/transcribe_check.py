"""Sample check only (bulletin-sample workflow), never used by the daily job.

  transcribe_check.py all BULLETIN.mp4 BULLETIN.json OUT      what the finished bulletin says, chapter by chapter
                                                             (OUT/transcript.txt), and each part's loudness (OUT/levels.txt)
  transcribe_check.py voices PLAN.json VOICES_DIR OUT         each narration file heard on its own, with no music or clip
                                                             sound, next to the words it was made from
                                                             (OUT/voices-transcript.txt), to check names and numbers

The audio is decoded by ffmpeg, not by faster-whisper's own reader (its PyAV call breaks on the runner's PyAV).
"""
import hashlib
import json
import os
import subprocess
import sys

import numpy as np
from faster_whisper import WhisperModel


def pcm(path, start=None, dur=None):
    cmd = ['ffmpeg', '-v', 'error']
    if start is not None:
        cmd += ['-ss', f'{start:.2f}', '-t', f'{dur:.2f}']
    cmd += ['-i', path, '-vn', '-ac', '1', '-ar', '16000', '-f', 's16le', '-']
    raw = subprocess.run(cmd, capture_output=True, check=True).stdout
    return np.frombuffer(raw, np.int16).astype(np.float32) / 32768.0


def loud(src, start, dur):
    r = subprocess.run(['ffmpeg', '-v', 'info', '-ss', f'{start:.2f}', '-t', f'{dur:.2f}', '-i', src, '-vn',
                        '-af', 'ebur128', '-f', 'null', '-'], capture_output=True, text=True)
    for line in r.stderr.split('Summary:')[-1].splitlines():
        if line.strip().startswith('I:'):
            return line.strip()
    return '?'


def whole(src, meta_path, out):
    model = WhisperModel('small', device='cpu', compute_type='int8')
    meta = json.load(open(meta_path))
    cs = meta.get('chapters', [])
    ends = [c['start'] for c in cs[1:]] + [meta.get('seconds', 0)]
    with open(f'{out}/transcript.txt', 'w') as f:
        for c, e in zip(cs, ends):
            segs, _ = model.transcribe(pcm(src, c['start'], max(1.0, e - c['start'])), language='hi', beam_size=5)
            f.write(f"== {c['start']:.1f} {c['title']}\n")
            for s in segs:
                f.write(f"{c['start'] + s.start:7.2f}  {s.text.strip()}\n")
    with open(f'{out}/levels.txt', 'w') as f:
        for c in cs:
            f.write(f"{c['start']:7.2f} {c['title']}: {loud(src, c['start'] + 0.5, 6.0)}\n")


def voices(plan_path, vdir, out):
    p = json.load(open(plan_path))
    texts = [p.get('intro_text') or ''] + [r.get('text') or '' for r in p.get('rundown', [])] + \
        [s.get('script') or '' for s in p.get('stories', [])]
    model = WhisperModel('medium', device='cpu', compute_type='int8')
    with open(f'{out}/voices-transcript.txt', 'w') as f:
        for t in texts:
            fp = os.path.join(vdir, hashlib.sha1(t.encode()).hexdigest()[:16] + '.mp3')
            if not t or not os.path.exists(fp):
                f.write(f'SCRIPT: {t}\nHEARD:  (no voice file)\n\n')
                continue
            segs, _ = model.transcribe(pcm(fp), language='hi', beam_size=5)
            f.write(f"SCRIPT: {t}\nHEARD:  {' '.join(s.text.strip() for s in segs)}\n\n")
    # words the smaller model may mishear, heard again by the largest one (only the start of those files, to keep it quick)
    doubt = [t for t in texts if t and 'नए' in t]
    if doubt:
        big = WhisperModel('large-v3', device='cpu', compute_type='int8')
        with open(f'{out}/voices-transcript.txt', 'a') as f:
            for t in doubt:
                fp = os.path.join(vdir, hashlib.sha1(t.encode()).hexdigest()[:16] + '.mp3')
                if os.path.exists(fp):
                    segs, _ = big.transcribe(pcm(fp, 0.0, 6.0), language='hi', beam_size=5)
                    f.write(f"LARGE, first 6 s of: {t[:60]}\nHEARD:  {' '.join(s.text.strip() for s in segs)}\n\n")


if __name__ == '__main__':
    if sys.argv[1] == 'all':
        whole(sys.argv[2], sys.argv[3], sys.argv[4])
    else:
        voices(sys.argv[2], sys.argv[3], sys.argv[4])
