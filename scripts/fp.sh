#!/usr/bin/env bash
# nexxo-fp: 8e0a6d5f
# Prints the expected nexxo-fp hash for a repo-relative path.
set -euo pipefail
[ $# -eq 1 ] || { echo "usage: scripts/fp.sh <path-from-repo-root>" >&2; exit 2; }
if command -v shasum >/dev/null 2>&1; then sha=(shasum -a 256); else sha=(sha256sum); fi
printf '%s' "6286432086013239:$1" | "${sha[@]}" | cut -c1-8
