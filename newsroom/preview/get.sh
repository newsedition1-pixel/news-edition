#!/bin/bash
# Preview branch only: the published Karnal video and OpenCV's own face finder model (YuNet, MIT), for blurring bystanders. Posts nothing.
set -e
mkdir -p out/pv
curl -fsSL -o out/pv/karnal-live.mp4 https://k6q9rdvofyugjlua.public.blob.vercel-storage.com/reels/2027-01-01/ians-pkg-haryana-f728746307.mp4
curl -fsSL -o out/pv/yunet.onnx https://media.githubusercontent.com/media/opencv/opencv_zoo/main/models/face_detection_yunet/face_detection_yunet_2023mar.onnx
curl -fsSL -o out/pv/yunet.LICENSE https://raw.githubusercontent.com/opencv/opencv_zoo/main/models/face_detection_yunet/LICENSE
sha256sum out/pv/*
ffprobe -v error -show_entries stream=codec_name,width,height,r_frame_rate,bit_rate:format=duration,size -of json out/pv/karnal-live.mp4
