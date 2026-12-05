#!/bin/sh
# Re-take every screenshot in shots/. Run from the repo root:
#   sh proto/ui/final/shoot.sh
# Widths under 500 carry @width in the hash: headless Chrome will not lay a
# window out narrower than 500px (see the note at the top of app.js).
set -e
P=proto/ui/final
S="node tools/ui/shot.ts $P/index.html"
STATES="plate selected chew lived died call call-ok call-empty end end-dead cracked log"
for st in $STATES; do
  $S $P/shots/$st-360x640.png --w 360 --h 640 --hash $st@360 >/dev/null
  $S $P/shots/$st-390x844.png --w 390 --h 844 --hash $st@390 >/dev/null
  $S $P/shots/$st-430x932.png --w 430 --h 932 --hash $st@430 >/dev/null
  $S $P/shots/$st-900x640.png --w 900 --h 640 --hash $st >/dev/null
done
for st in inline inline-old; do
  $S $P/shots/$st-320x512.png --w 320 --h 512 --hash $st@320 >/dev/null
  $S $P/shots/$st-390x512.png --w 390 --h 512 --hash $st@390 >/dev/null
  $S $P/shots/$st-720x512.png --w 720 --h 512 --hash $st >/dev/null
done
echo "wrote $(ls $P/shots | wc -l | tr -d ' ') screenshots to $P/shots"
