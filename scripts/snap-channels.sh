#!/usr/bin/env bash
# Print the Snap Store channels a release tag goes to, comma separated.
#
#   scripts/snap-channels.sh v0.2.0-beta.9   # beta,edge
#   scripts/snap-channels.sh v0.2.0          # stable,candidate,beta,edge
#
# A Snap revision only reaches the channels it's released to: the store never moves a beta
# up to stable by itself, and someone who installed from `beta` stays on whatever `beta`
# last got. So each release goes to its own channel and every less stable one, and the
# desktop release workflow passes this list to electron-builder (`snapcraft.core24.publish.channels`).
#
# - final version (v1.2.3): stable, candidate, beta, edge
# - release candidate (v1.2.3-rc.1): candidate, beta, edge
# - beta (v1.2.3-beta.4): beta, edge
# - any other prerelease (alpha, nightly…): edge
set -euo pipefail

[[ $# -eq 1 ]] || { echo "usage: $0 <release tag, e.g. v0.2.0-beta.9>" >&2; exit 2; }
TAG="$1"

if [[ ! "$TAG" =~ ^v?[0-9]+\.[0-9]+\.[0-9]+(-([0-9A-Za-z.-]+))?$ ]]; then
    echo "$0: '$TAG' isn't a version tag like v1.2.3 or v1.2.3-beta.4" >&2
    exit 1
fi
PRERELEASE="${BASH_REMATCH[2]}"
# The prerelease id, as electron-updater reads it: "beta.4" -> "beta"
ID="${PRERELEASE%%.*}"

case "$ID" in
    "") echo "stable,candidate,beta,edge" ;;
    rc) echo "candidate,beta,edge" ;;
    beta) echo "beta,edge" ;;
    *) echo "edge" ;;
esac
