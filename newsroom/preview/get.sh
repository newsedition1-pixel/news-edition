#!/bin/bash
# Preview branch only: the clips of one IANS story (for the owner's sample), their full texts and what is said in them. Posts nothing.
set -e
mkdir -p out/pv
node preview/get.mjs
python3 -m pip install --quiet faster-whisper
python3 preview/hear.py out/pv/*.mp4
bash preview/deliver.sh claude/tv-package-preview-files
