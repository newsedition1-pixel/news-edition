# Preview branch only: the face finder and the lips check with the real OpenCV, as ians-auto.yml installs it. No paid call, nothing posted.
python3 -m pip install --quiet pillow numpy "opencv-python-headless>=4.9,<5"
python3 ians/ians_blur.py --ready && echo "check finder ready"
echo "check lips: $(python3 ians/ians_lips.py assets/anchor-tv-greeting.mp4)"
ffmpeg -v error -y -i assets/anchor-tv-greeting.mp4 -af adelay=240 -c:v copy late.mp4; echo "check lips late: $(python3 ians/ians_lips.py late.mp4)"
echo "check faces: $(python3 ians/ians_shots.py faces assets/anchor-tv-greeting.mp4 '[[0.2,2.8]]')"
ffmpeg -v error -y -f lavfi -i testsrc2=s=1280x720:d=4:r=25 plain.mp4; echo "check no face: $(python3 ians/ians_shots.py faces plain.mp4 '[[0.2,2.8]]')"
echo "check heads: $(python3 ians/ians_face.py crop assets/anchor-tv-greeting.mp4 0 3)"
(cd ians && python3 test_lips.py) | sed 's/^/check /'
