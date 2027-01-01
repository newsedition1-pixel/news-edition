"""Sample check only (bulletin-sample workflow): what the finished bulletin actually says, so names and numbers can be
compared with the script, and how loud the music bed is against the narration. Writes out/transcript.txt and
out/levels.txt. Never used by the daily job."""
import json
import subprocess
import sys

src, plan_path, out_dir = sys.argv[1], sys.argv[2], sys.argv[3]

from faster_whisper import WhisperModel  # noqa: E402

import numpy as np  # noqa: E402

# the audio decoded by ffmpeg, not by faster-whisper's own reader (its PyAV call breaks on the runner's PyAV)
raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', src, '-vn', '-ac', '1', '-ar', '16000', '-f', 's16le', '-'],
                     capture_output=True, check=True).stdout
audio = np.frombuffer(raw, np.int16).astype(np.float32) / 32768.0
model = WhisperModel('small', device='cpu', compute_type='int8')
segs, _ = model.transcribe(audio, language='hi', beam_size=5, vad_filter=False)
with open(f'{out_dir}/transcript.txt', 'w') as f:
    for s in segs:
        f.write(f'{s.start:7.2f} {s.end:7.2f}  {s.text.strip()}\n')


def loud(start, dur):
    r = subprocess.run(['ffmpeg', '-v', 'info', '-ss', f'{start:.2f}', '-t', f'{dur:.2f}', '-i', src, '-vn',
                        '-af', 'ebur128', '-f', 'null', '-'], capture_output=True, text=True)
    tail = r.stderr.split('Summary:')[-1]
    for line in tail.splitlines():
        if line.strip().startswith('I:'):
            return line.strip()
    return '?'


meta = json.load(open(plan_path)) if plan_path else {}
with open(f'{out_dir}/levels.txt', 'w') as f:
    f.write(f'title (music only) 0-5s: {loud(0.5, 4.5)}\n')
    for c in meta.get('chapters', []):
        f.write(f"{c['start']:7.2f} {c['title']}: {loud(c['start'] + 0.5, 6.0)}\n")
