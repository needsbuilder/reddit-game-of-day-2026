#!/bin/sh
# Re-take screenshots through frame.html (see the note there).
#   sh shoot.sh                    the full set NOTES.md lists, into shots/
#   sh shoot.sh DIR W H state...   the named states at W x H, into DIR
cd "$(dirname "$0")" || exit 1
ROOT=../../..
shot() { # out-file width height state
  node "$ROOT/tools/ui/shot.ts" frame.html "$1" --w "$2" --h "$3" --hash "$4@$2x$3" >/dev/null && echo "$1"
}
if [ $# -gt 3 ]; then
  OUT=$1; W=$2; H=$3; shift 3
  mkdir -p "$OUT"
  for s in "$@"; do shot "$OUT/$s-$W.png" "$W" "$H" "$s"; done
  exit 0
fi
OUT=shots
mkdir -p "$OUT"
shot "$OUT/inline.png" 390 512 inline
shot "$OUT/inline-old.png" 390 512 inline-old
shot "$OUT/inline-320.png" 320 512 inline
shot "$OUT/inline-720.png" 720 512 inline
for s in plate selected chew lived died call end cracked log; do shot "$OUT/$s.png" 390 844 "$s"; done
# two extra variants, not in the brief: an accepted guess, and the end card after a death
shot "$OUT/call-ok.png" 390 844 call-ok
shot "$OUT/end-dead.png" 390 844 end-dead
shot "$OUT/plate-360.png" 360 640 plate
shot "$OUT/plate-desktop.png" 900 640 plate
