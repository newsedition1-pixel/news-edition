#!/bin/bash
# Preview branch only: brings one IANS clip over for editing (1080p, smaller file). Posts nothing.
mkdir -p out/pv; cd out/pv
curl -s -m 200 -o /tmp/src.mp4 -w "%{http_code} %{size_download}\n" https://d2lnbwhcsmj8tp.cloudfront.net/videos/301226_ed_vo_pkg_sonipat_asi_thar_accident-raw.mp4
ffmpeg -loglevel error -y -i /tmp/src.mp4 -c:v libx264 -crf 20 -preset fast -c:a aac -b:a 192k sonipat.mp4
