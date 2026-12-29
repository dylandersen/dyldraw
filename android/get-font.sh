#!/bin/sh
# Get an unmodified copy directly from Fontshare for embedding in this app.
set -eu
cd "$(dirname "$0")"
archive=$(mktemp)
trap 'rm -f "$archive" "$archive.ttf"' EXIT
curl -fLsS https://api.fontshare.com/v2/fonts/download/cabinet-grotesk -o "$archive"
unzip -p "$archive" '*/Fonts/TTF/CabinetGrotesk-Variable.ttf' > "$archive.ttf"
echo "7414b4594ad71ac3d236a9f8d4ab6c45c39582893b22c94e2647694fe9e29b5e  $archive.ttf" | shasum -a 256 -c -
mkdir -p fonts
mv "$archive.ttf" fonts/CabinetGrotesk-Variable.ttf
unzip -p "$archive" '*/License/FFL.txt' > fonts/FFL.txt
