#!/bin/sh
# Shoot every expanded state at one size into a folder, for the look-and-fix
# rounds:  sh proto/ui/plate/matrix.sh <out-dir> <w> <h>
set -e
OUT=$1; W=$2; H=$3
mkdir -p "$OUT"
SUFFIX=""; [ "$W" -lt 500 ] && SUFFIX="@$W"
for st in plate selected chew lived died call call-ok end end-dead cracked log; do
  node tools/ui/shot.ts proto/ui/plate/index.html "$OUT/$st-$W.png" --w $W --h $H --scale 1 --hash "$st$SUFFIX" >/dev/null
done
