set -e
python3 -m pip install --quiet faster-whisper numpy &
node preview/iran.mjs; wait
python3 preview/hear.py out/pv/*.mp4
bash preview/deliver.sh claude/tv-package-files
echo "check done"
