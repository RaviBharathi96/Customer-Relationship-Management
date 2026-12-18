#!/bin/bash
set -euo pipefail
if [[ $(uname -s) != Darwin ]]; then
  echo 'Building the desktop app requires macOS and Swift 6 (Xcode 16 or newer).' >&2
  exit 1
fi
root=$(cd -- "$(dirname -- "$0")/.." && pwd)
package="$root/desktop"
profile="${KINLO_DESKTOP_BUILD:-release}"
output="${KINLO_DESKTOP_OUTPUT_DIR:-$package/dist}"
[[ "$profile" == release || "$profile" == debug ]] || { echo 'Invalid build profile.' >&2; exit 1; }
if [[ "$profile" == debug ]]; then
  export KINLO_API_ORIGIN="${KINLO_API_ORIGIN:-http://127.0.0.1:3000}"
  app="$output/Kinlo Development.app"
else
  : "${KINLO_API_ORIGIN:?Set the public HTTPS API origin before building a release app}"
  export KINLO_API_ORIGIN
  app="$output/Kinlo.app"
fi
export KINLO_DESKTOP_BUILD="$profile"
origin=$(node --input-type=module <<'JS'
try {
 const url=new URL(process.env.KINLO_API_ORIGIN);
 const local=['127.0.0.1','[::1]'].includes(url.hostname);
 if(url.username||url.password||url.search||url.hash||url.pathname!=='/'||!/^([a-z\d.-]+|\[[a-f\d:]+\])$/i.test(url.hostname)) throw new Error();
 if(url.protocol!=='https:'&&!(process.env.KINLO_DESKTOP_BUILD==='debug'&&url.protocol==='http:'&&local)) throw new Error();
 console.log(url.origin);
} catch {console.error('Invalid API origin: release requires credential-free HTTPS; debug permits literal loopback HTTP only.');process.exit(1);}
JS
)
swift build --package-path "$package" -c "$profile"
bin_dir=$(swift build --package-path "$package" -c "$profile" --show-bin-path)
mkdir -p "$app/Contents/MacOS" "$app/Contents/Resources"
icons=$(mktemp -d)
trap 'rm -rf "$icons"' EXIT
mkdir "$icons/Kinlo.iconset"
for size in 16 32 128 256 512; do
  sips -z "$size" "$size" "$root/design/kinlo/kinlo-mark.png" --out "$icons/Kinlo.iconset/icon_${size}x${size}.png" >/dev/null
  double=$((size * 2))
  sips -z "$double" "$double" "$root/design/kinlo/kinlo-mark.png" --out "$icons/Kinlo.iconset/icon_${size}x${size}@2x.png" >/dev/null
done
iconutil -c icns "$icons/Kinlo.iconset" -o "$app/Contents/Resources/Kinlo.icns"
install -m 755 "$bin_dir/Relay" "$app/Contents/MacOS/Relay"
install -m 644 "$package/Info.plist" "$app/Contents/Info.plist"
/usr/libexec/PlistBuddy -c "Add :KinloAPIOrigin string $origin" "$app/Contents/Info.plist"
if [[ "$profile" == debug ]]; then
  /usr/libexec/PlistBuddy -c 'Set :CFBundleDisplayName Kinlo Development' "$app/Contents/Info.plist"
  /usr/libexec/PlistBuddy -c 'Set :CFBundleIdentifier com.relaycrm.desktop.development' "$app/Contents/Info.plist"
  /usr/libexec/PlistBuddy -c 'Add :NSAppTransportSecurity dict' "$app/Contents/Info.plist"
  /usr/libexec/PlistBuddy -c 'Add :NSAppTransportSecurity:NSAllowsLocalNetworking bool true' "$app/Contents/Info.plist"
  /usr/libexec/PlistBuddy -c 'Add :NSAppTransportSecurity:NSExceptionDomains dict' "$app/Contents/Info.plist"
  /usr/libexec/PlistBuddy -c 'Add :NSAppTransportSecurity:NSExceptionDomains:127.0.0.1 dict' "$app/Contents/Info.plist"
  /usr/libexec/PlistBuddy -c 'Add :NSAppTransportSecurity:NSExceptionDomains:127.0.0.1:NSExceptionAllowsInsecureHTTPLoads bool true' "$app/Contents/Info.plist"
fi
codesign --force --sign - "$app"
codesign --verify --strict "$app"
printf 'Built %s (%s). Ad-hoc signing is local-only, not notarized distribution.\n' "$app" "$profile"
