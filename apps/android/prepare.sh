#!/usr/bin/env bash
# Runs after `npx cap add android`: app icons, splash screens, version and release signing.
# Inputs (env): VERSION_NAME (e.g. 1.0.7), VERSION_CODE (integer, must always increase).
set -euo pipefail
cd "$(dirname "$0")"

BG=$(node -p "require('../app.json').background")
RES=android/app/src/main/res
ICON=../icon.png            # normal icon (512x512)
MASK=../icon-maskable.png   # full-bleed icon, safe zone in the middle 80%

# --- launcher icons ---------------------------------------------------------
for spec in mdpi:48:108 hdpi:72:162 xhdpi:96:216 xxhdpi:144:324 xxxhdpi:192:432; do
  IFS=: read -r d L F <<<"$spec"
  dir="$RES/mipmap-$d"
  convert "$ICON" -resize "${L}x${L}" "$dir/ic_launcher.png"
  convert "$MASK" -resize "${L}x${L}" \( -size "${L}x${L}" xc:none -fill white -draw "circle $((L/2)),$((L/2)) $((L/2)),0" \) \
    -compose DstIn -composite "$dir/ic_launcher_round.png"
  # Adaptive icon (Android 8+): the maskable image is the background, the foreground is empty.
  convert "$MASK" -resize "${F}x${F}" "$dir/ic_launcher_background.png"
  convert -size "${F}x${F}" xc:none "$dir/ic_launcher_foreground.png"
done
for f in ic_launcher ic_launcher_round; do
  cat > "$RES/mipmap-anydpi-v26/$f.xml" <<'XML'
<?xml version="1.0" encoding="utf-8"?>
<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">
    <background android:drawable="@mipmap/ic_launcher_background"/>
    <foreground android:drawable="@mipmap/ic_launcher_foreground"/>
</adaptive-icon>
XML
done
rm -f "$RES/values/ic_launcher_background.xml"

# --- splash screens: app background colour with the icon in the middle --------
find "$RES" -name 'splash.png' | while read -r s; do
  W=$(identify -format '%w' "$s"); H=$(identify -format '%h' "$s")
  S=$(( (W < H ? W : H) * 32 / 100 ))
  convert -size "${W}x${H}" "xc:$BG" \( "$ICON" -resize "${S}x${S}" \) -gravity center -composite "$s"
done

# --- version, target SDK and signing -------------------------------------------
python3 - "$VERSION_NAME" "$VERSION_CODE" <<'PY'
import re, sys
name, code = sys.argv[1], sys.argv[2]
p = 'android/app/build.gradle'
g = open(p).read()
g = re.sub(r'versionCode \d+', f'versionCode {code}', g)
g = re.sub(r'versionName "[^"]*"', f'versionName "{name}"', g)
signing = '''    signingConfigs {
        release {
            storeFile file(System.getenv("KS_PATH"))
            storePassword System.getenv("KS_PASS")
            keyAlias System.getenv("KS_ALIAS")
            keyPassword System.getenv("KS_PASS")
        }
    }
    buildTypes {'''
g = g.replace('    buildTypes {', signing, 1)
g = g.replace('        release {\n            minifyEnabled false', '        release {\n            signingConfig signingConfigs.release\n            minifyEnabled false', 1)
assert 'signingConfig signingConfigs.release' in g, 'signing patch failed'
open(p, 'w').write(g)
# Target Android 14 behaviour: Android 15 forces edge-to-edge, which would put the
# website under the status bar. (Raise to 35 if publishing on the Play Store.)
v = 'android/variables.gradle'
t = open(v).read()
t = re.sub(r'targetSdkVersion = \d+', 'targetSdkVersion = 34', t)
open(v, 'w').write(t)
print(f'android: version {name} ({code}), signing + targetSdk patched')
PY
