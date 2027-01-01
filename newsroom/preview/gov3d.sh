#!/bin/bash
# Preview branch only: one 3D sample on a Haryana political story, for the owner to watch. Posts nothing (NEWSROOM_PUBLISH=off).
set -e
sudo apt-get install -y -qq libraqm0 libfribidi0 libharfbuzz0b >/dev/null
npm ci --no-audit --no-fund >/dev/null
python3 -m pip install --quiet pillow numpy 'opencv-python-headless<5'
STORY_FILE=preview/gov-story.json PACKAGE_DESK=haryana NEWSROOM_PUBLISH=off node package/run.mjs
mkdir -p out/pv && cp out/package-short.mp4 out/package-words.json out/package/spec.json out/pv/ && cp out/cover/*.jpg out/pv/ || true
cp out/package/p*.png out/package/bg/*.jpg out/pv/ 2>/dev/null || true
cp out/package/bg/c_flag/0100.jpg out/pv/c_flag.jpg 2>/dev/null || true
mkdir -p out/pv/vo && cp out/package/s*.mp3 out/pv/vo/
