python3 -m pip install --quiet pillow numpy "opencv-python-headless>=4.9,<5"
node preview/hgclips.mjs
ls out/pv/*.mp4 >/dev/null 2>&1 || exit 0
python3 ians/ians_blur.py --ready
for f in out/pv/*.mp4; do ffmpeg -v error -y -i $f -vf fps=25 -c:v libx264 -crf 15 -c:a aac x.mp4; echo "check $f $(python3 ians/ians_lips.py x.mp4)"; done
bash preview/deliver.sh claude/tv-package-files
