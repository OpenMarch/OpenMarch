#!/usr/bin/env bash
# cspell:words endgroup
# Packages the Apple Silicon and the Intel Mac app at the same time, on one Mac.
#
#   bash scripts/package-both-macs.sh [electron-builder args]
#
# Most of each one's time goes on signing and waiting for Apple to notarize it. Run from
# apps/desktop.
set -u

WORK=$(mktemp -d)

# electron-builder names its signing keychain after the project's folder and replaces one that is
# there, so each build needs its own place for it
package() {
    local arch=$1
    shift
    mkdir -p "$WORK/$arch/tmp" "$WORK/$arch/cache"
    APP_BUILDER_TMP_DIR="$WORK/$arch/tmp" ELECTRON_BUILDER_CACHE="$WORK/$arch/cache" \
        pnpm exec electron-builder --mac dmg zip "--$arch" "$@" > "$WORK/$arch.log" 2>&1
}

package arm64 "$@" &
arm64=$!
# Each build adds its keychain to the Mac's list by writing the whole list again. Once the first
# one is signing, its keychain is there and the second one keeps it
while kill -0 "$arm64" 2> /dev/null && ! grep -q "• signing" "$WORK/arm64.log" 2> /dev/null; do
    sleep 1
done
package x64 "$@" &
x64=$!

wait "$arm64"
arm64_status=$?
wait "$x64"
x64_status=$?

for arch in arm64 x64; do
    echo "::group::$arch"
    cat "$WORK/$arch.log"
    echo "::endgroup::"
done
echo "arm64 exited with $arm64_status, x64 with $x64_status"
[ "$arm64_status" -eq 0 ] && [ "$x64_status" -eq 0 ]
