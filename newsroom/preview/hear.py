# Preview branch only: word-timed Hindi text of each clip (faster-whisper, on this runner).
import json, subprocess, sys
import numpy as np
from faster_whisper import WhisperModel
m = WhisperModel('large-v3-turbo', device='cpu', compute_type='int8', cpu_threads=4)
for f in sys.argv[1:]:
    raw = subprocess.check_output(['ffmpeg', '-v', 'error', '-i', f, '-vn', '-ac', '1', '-ar', '16000', '-f', 'f32le', '-'])
    segs, info = m.transcribe(np.frombuffer(raw, dtype=np.float32), language='hi', word_timestamps=True, vad_filter=True, beam_size=3)
    out = [{'start': round(s.start, 2), 'end': round(s.end, 2), 'text': s.text.strip(), 'words': [[round(w.start, 2), round(w.end, 2), w.word.strip()] for w in s.words or []]} for s in segs]
    json.dump(out, open(f[:-4] + '.json', 'w'), ensure_ascii=False)
    print(f, len(out), flush=True)
