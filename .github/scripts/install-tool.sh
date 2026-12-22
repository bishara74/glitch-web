#!/usr/bin/env bash
# Downloads one release archive, checks its SHA-256 and puts its folder on PATH for later steps.
# Usage: install-tool.sh <name> <url of a .tar.gz> <sha256>
set -euo pipefail

name=$1
url=$2
sha256=$3
dir="$RUNNER_TEMP/tools/$name"

mkdir -p "$dir"
curl --fail --silent --show-error --location --retry 3 --output "$dir.tar.gz" "$url"
echo "$sha256  $dir.tar.gz" | sha256sum --check --quiet
tar --extract --gzip --file "$dir.tar.gz" --directory "$dir"
echo "$dir" >> "$GITHUB_PATH"
