#!/usr/bin/env bash
# Draws the WebMix mark (design/assets/Logos/webmix-mark.svg: a pgm red rounded square
# with a bg disc, two fixed inks) as Android launcher icons and splash screens.
set -euo pipefail
RES=android/app/src/main/res
RED='#ef4444'   # logo ink (pgm)
INK='#090b0f'   # logo ink and app ground (bg)

mark() { # size out [scale-of-canvas]
  local s=$1 out=$2 k=${3:-1}
  local m=$(awk "BEGIN{print $s*$k}") o=$(awk "BEGIN{print ($s-$s*$k)/2}")
  local r=$(awk "BEGIN{print $m*8/32}") c=$(awk "BEGIN{print $s/2}") d=$(awk "BEGIN{print $m*6/32}")
  convert -size ${s}x${s} xc:none -fill "$RED" -draw "roundrectangle $o,$o $(awk "BEGIN{print $o+$m-1}"),$(awk "BEGIN{print $o+$m-1}") $r,$r" \
    -fill "$INK" -draw "circle $c,$c $c,$(awk "BEGIN{print $c-$d}")" "$out"
}

for pair in mdpi:48 hdpi:72 xhdpi:96 xxhdpi:144 xxxhdpi:192; do
  d=${pair%%:*}; s=${pair##*:}
  mark "$s" "$RES/mipmap-$d/ic_launcher.png" 0.84
  mark "$s" "$RES/mipmap-$d/ic_launcher_round.png" 0.72
  # adaptive foreground: 108dp canvas, mark inside the 66dp safe zone
  f=$(( s * 108 / 48 ))
  mark "$f" "$RES/mipmap-$d/ic_launcher_foreground.png" 0.5
done
printf '<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <color name="ic_launcher_background">%s</color>\n</resources>\n' "$INK" > "$RES/values/ic_launcher_background.xml"

# splash: the mark centred on the app ground
for f in "$RES"/drawable*/splash.png; do
  read -r w h < <(identify -format '%w %h\n' "$f")
  s=$(( (w < h ? w : h) / 4 ))
  mark "$s" /tmp/wm-mark.png 1
  convert -size ${w}x${h} xc:"$INK" /tmp/wm-mark.png -gravity center -composite "$f"
done
rm -f /tmp/wm-mark.png
