#!/bin/bash
# Preview branch only: downloads two IANS clips, small contact sheets, and the spoken words. Posts nothing.
mkdir -p out/pv; cd out/pv
H=https://d2lnbwhcsmj8tp.cloudfront.net/videos
for n in 301226_ed_vo_pkg_sonipat_asi_thar_accident; do
  curl -s -m 200 -o src-$n.mp4 -w "$n %{http_code} %{size_download}\n" $H/$n-raw.mp4
  ffprobe -v error -show_entries format=duration,bit_rate:stream=codec_name,width,height,r_frame_rate -of csv=p=0 src-$n.mp4
  ffmpeg -loglevel error -y -i src-$n.mp4 -vf "fps=1,scale=320:-2,drawtext=text='%{pts\:hms}':fontsize=22:fontcolor=yellow:x=5:y=5,tile=8x8" -q:v 4 sheet-$n-%d.jpg
  ffmpeg -loglevel error -y -i src-$n.mp4 -vf "scale=-2:'min(720,ih)'" -c:v libx264 -crf 24 -preset veryfast -c:a aac -b:a 128k web-$n.mp4
  ffmpeg -loglevel error -y -i src-$n.mp4 -vn -ac 1 -ar 16000 -b:a 48k a-$n.mp3
  curl -s -m 200 https://api.elevenlabs.io/v1/speech-to-text -H "xi-api-key: $ELEVENLABS_API_KEY" -F model_id=scribe_v1 -F language_code=hi -F diarize=true -F timestamps_granularity=word -F file=@a-$n.mp3 > stt-$n.json
  head -c 300 stt-$n.json; echo
  ls -la
done
