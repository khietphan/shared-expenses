#!/usr/bin/env bash
# nexxo-fp: 08eea422
# Fails if any non-merge commit in <range> lacks a final "Agent: <tool> / <model>" line.
# Dependabot commits are skipped: they cannot carry the trailer.
set -euo pipefail
[ $# -eq 1 ] || { echo "usage: scripts/check-commit-trailers.sh <range>" >&2; exit 2; }
bad=0
shas=$(git rev-list --no-merges "$1")
while read -r sha; do
  [ -n "$sha" ] || continue
  [ "$(git log -1 --format=%ae "$sha")" != "49699333+dependabot[bot]@users.noreply.github.com" ] || continue
  last=$(git log -1 --format=%B "$sha" | grep -v '^[[:space:]]*$' | tail -n 1 || true)
  if ! printf '%s' "$last" | grep -Eq '^Agent: .+ / .+$'; then
    echo "missing Agent trailer: $(git log -1 --format='%h %s' "$sha")"
    bad=1
  fi
done <<< "$shas"
exit $bad
