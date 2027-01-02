#!/bin/bash
# Preview branch only: the clips of one IANS story (for the owner's sample), their full texts and what is said in them. Posts nothing.
set -e
mkdir -p out/pv
python3 -m pip install --quiet faster-whisper &
node preview/get.mjs
bash preview/deliver.sh claude/tv-package-preview-files
wait
python3 preview/hear.py out/pv/*.mp4
rm out/pv/*.mp4
bash preview/deliver.sh claude/tv-package-preview-words
