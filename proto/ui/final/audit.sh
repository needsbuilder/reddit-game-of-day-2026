#!/bin/sh
# Print the audit (see audit.js). Run from the repo root: sh proto/ui/final/audit.sh
"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" --headless=new --disable-gpu \
  --allow-file-access-from-files --window-size=1000,1000 --virtual-time-budget=600000 \
  --dump-dom "file://$PWD/proto/ui/final/audit.html" 2>/dev/null \
  | sed -n '/<pre id="out">/,/<\/pre>/p' | sed -e 's/<[^>]*>//g' -e 's/&gt;/>/g' -e 's/&lt;/</g' -e 's/&amp;/\&/g'
