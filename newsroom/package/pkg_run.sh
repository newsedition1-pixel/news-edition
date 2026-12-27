#!/bin/bash
# pkg_run.sh spec.json vo_dir out_dir : renders 9:16 Short and 16:9 video with mixed audio
set -e
SPEC=$1; VO=$2; OUT=$3; HERE=$(cd "$(dirname "$0")" && pwd)
mkdir -p $OUT/parts
for fmt in "1080 1920 v" "1920 1080 h"; do set -- $fmt
  python3 $HERE/pkg_render.py $SPEC $1 $2 0 0 timeline > $OUT/tl_$3.json
  TOT=$(python3 -c "import json;print(json.load(open('$OUT/tl_$3.json'))['total'])")
  N=$(python3 -c "import math;print(math.ceil($TOT*25))"); C=$(( (N+3)/4 ))
  for i in 0 1 2 3; do a=$((i*C)); b=$(( (i+1)*C )); [ $b -gt $N ] && b=$N
    python3 $HERE/pkg_render.py $SPEC $1 $2 $a $b $OUT/parts/$3_$i.mp4 &
  done; wait
  printf "file 'parts/$3_%d.mp4'\n" 0 1 2 3 > $OUT/list_$3.txt
  python3 $HERE/pkg_mix.py $OUT/tl_$3.json $VO $OUT/mix_$3.wav
  ffmpeg -y -loglevel error -i $OUT/mix_$3.wav -af loudnorm=I=-14:TP=-1.5:LRA=11 -c:a aac -b:a 192k $OUT/mix_$3.m4a
  (cd $OUT && ffmpeg -y -loglevel error -f concat -safe 0 -i list_$3.txt -i mix_$3.m4a -c:v copy -c:a copy -shortest out_$3.mp4)
done
echo DONE
