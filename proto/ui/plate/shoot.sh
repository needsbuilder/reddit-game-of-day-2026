#!/bin/sh
# Re-take every screenshot in shots/. Run from the repo root:
#   sh proto/ui/plate/shoot.sh
# Widths under 500 carry @width in the hash: see the note at the top of app.js.
set -e
P=proto/ui/plate
S="node tools/ui/shot.ts $P/index.html"
for st in plate selected chew lived died call call-ok end end-dead cracked log; do
  $S $P/shots/$st.png --w 390 --h 844 --hash $st@390
done
$S $P/shots/inline.png --w 390 --h 512 --hash inline@390
$S $P/shots/inline-old.png --w 390 --h 512 --hash inline-old@390
$S $P/shots/inline-320.png --w 320 --h 512 --hash inline@320
$S $P/shots/inline-720.png --w 720 --h 512 --hash inline
$S $P/shots/plate-360.png --w 360 --h 640 --hash plate@360
$S $P/shots/plate-desktop.png --w 900 --h 640 --hash plate
