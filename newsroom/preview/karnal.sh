#!/bin/bash
# Preview branch only: the Karnal story of 1 Jan, made again with the quotes cut to the speech. Posts nothing.
set -e
sudo apt-get install -y -qq tesseract-ocr tesseract-ocr-hin libraqm0 libfribidi0 libharfbuzz0b >/dev/null
npm ci --no-audit --no-fund >/dev/null
python3 -m pip install --quiet pillow numpy 'opencv-python-headless>=4.9,<5'
mkdir -p out/pv; node preview/karnal.mjs
