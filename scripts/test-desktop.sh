#!/bin/bash
set -euo pipefail
root=$(cd -- "$(dirname -- "$0")/.." && pwd)
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
swiftc "$root/desktop/Sources/Relay/APIError.swift" \
  "$root/desktop/Sources/Relay/APIEndpoint.swift" \
  "$root/desktop/Tests/EndpointSecurityChecks.swift" -o "$tmp/endpoint-checks"
"$tmp/endpoint-checks"
