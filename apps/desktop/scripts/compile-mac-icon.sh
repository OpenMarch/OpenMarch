#!/usr/bin/env bash
# Compiles the macOS app icon, build/icon.icon (made in Icon Composer), into the files the app
# bundle carries: build/icon-compiled/Assets.car (the layered glass icon macOS 26 draws) and
# build/icon-compiled/icon.icns (the flat icon older macOS shows). Both are committed, and
# electron-builder.json5 packs them, so builds never run actool: Xcode 26's actool crashes on
# GitHub's macos-15 arm64 runner.
#
# Run it on a Mac with Xcode 26 or later after editing build/icon.icon, and commit the result:
#   pnpm --dir apps/desktop run icon:mac
# The arguments match electron-builder's own Icon Composer step (app-builder-lib
# util/macosIconComposer.js), so the app icon is named "Icon" in the catalog.
set -euo pipefail

cd "$(dirname "$0")/.."
SRC=build/icon.icon
OUT=build/icon-compiled

VERSION=$(xcrun actool --version | grep -A1 short-bundle-version | sed -n 's:.*<string>\(.*\)</string>.*:\1:p')
case "$VERSION" in
    2[6-9]* | [3-9][0-9]*) ;;
    *)
        echo "actool $VERSION is too old: compiling $SRC needs Xcode 26 or later" >&2
        exit 1
        ;;
esac

TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT
cp -R "$SRC" "$TMP/Icon.icon"
mkdir "$TMP/out"
xcrun actool "$TMP/Icon.icon" --compile "$TMP/out" \
    --output-format human-readable-text --notices --warnings \
    --output-partial-info-plist "$TMP/out/partial-info.plist" \
    --app-icon Icon --include-all-app-icons --accent-color AccentColor \
    --enable-on-demand-resources NO --development-region en --target-device mac \
    --minimum-deployment-target 26.0 --platform macosx

mkdir -p "$OUT"
cp "$TMP/out/Assets.car" "$OUT/Assets.car"
cp "$TMP/out/Icon.icns" "$OUT/icon.icns"
echo "Compiled $SRC with actool $VERSION into $OUT"
