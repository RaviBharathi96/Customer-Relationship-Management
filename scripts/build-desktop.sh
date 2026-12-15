#!/bin/bash
set -euo pipefail

if [[ $(uname -s) != Darwin ]]; then
  echo 'Building Relay.app requires macOS and Swift 6 (Xcode 16 or newer).' >&2
  exit 1
fi

root=$(cd -- "$(dirname -- "$0")/.." && pwd)
package="$root/desktop"
app="$package/dist/Relay.app"

swift build --package-path "$package" -c release
bin_dir=$(swift build --package-path "$package" -c release --show-bin-path)
mkdir -p "$app/Contents/MacOS"
install -m 755 "$bin_dir/Relay" "$app/Contents/MacOS/Relay"
install -m 644 "$package/Info.plist" "$app/Contents/Info.plist"
codesign --force --sign - "$app"
codesign --verify --strict "$app"
printf 'Built %s\n' "$app"
