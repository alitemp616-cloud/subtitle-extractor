#!/bin/sh
# Builds "Subtitle Extractor.app" and the installer DMG into release/. Needs Xcode command line tools and Node.
set -eu
cd "$(dirname "$0")"
VERSION=2.2.1
APP="release/stage/Subtitle Extractor.app"

[ -d node_modules ] || npm ci
npm run build
swift build -c release
rm -rf release/stage
mkdir -p "$APP/Contents/MacOS" "$APP/Contents/Resources" release/AppIcon.iconset
cp .build/release/SubtitleExtractor "$APP/Contents/MacOS/"
cp -R dist "$APP/Contents/Resources/web"

for size in 16 32 128 256 512; do
  sips -z $size $size assets/icon.png --out "release/AppIcon.iconset/icon_${size}x${size}.png" >/dev/null
  sips -z $((size * 2)) $((size * 2)) assets/icon.png --out "release/AppIcon.iconset/icon_${size}x${size}@2x.png" >/dev/null
done
iconutil -c icns release/AppIcon.iconset -o "$APP/Contents/Resources/AppIcon.icns"
rm -rf release/AppIcon.iconset

cat > "$APP/Contents/Info.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>CFBundleName</key><string>Subtitle Extractor</string>
  <key>CFBundleDisplayName</key><string>Subtitle Extractor</string>
  <key>CFBundleIdentifier</key><string>com.subtitleextractor.app</string>
  <key>CFBundleExecutable</key><string>SubtitleExtractor</string>
  <key>CFBundleIconFile</key><string>AppIcon</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleShortVersionString</key><string>$VERSION</string>
  <key>CFBundleVersion</key><string>$VERSION</string>
  <key>LSMinimumSystemVersion</key><string>14.0</string>
  <key>LSApplicationCategoryType</key><string>public.app-category.utilities</string>
  <key>NSHighResolutionCapable</key><true/>
</dict></plist>
PLIST

# Ad-hoc signature (no paid Apple Developer ID, so no notarisation).
codesign --force --sign - "$APP"
codesign --verify --strict "$APP"

ln -s /Applications release/stage/Applications
hdiutil create -volname "Subtitle Extractor" -srcfolder release/stage -fs HFS+ -format UDZO -ov "release/Subtitle-Extractor-$VERSION.dmg" >/dev/null
rm -rf release/stage
echo "Built release/Subtitle-Extractor-$VERSION.dmg"
