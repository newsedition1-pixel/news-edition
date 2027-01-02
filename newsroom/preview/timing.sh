sudo apt-get install -y -qq tesseract-ocr tesseract-ocr-hin >/dev/null
python3 -m pip install --quiet pillow numpy "opencv-python-headless>=4.9,<5"
python3 ians/ians_blur.py --ready
echo "check lips $(python3 ians/ians_lips.py assets/anchor-tv-greeting.mp4)"
node preview/timing.mjs
