#!/bin/sh
set -eu
cd "$(dirname "$0")/.."

BRISK_TIMEOUT=20000 node tools/brisk/cli.js --bail
npm run --silent lint:docs

if npm pack --dry-run --json --ignore-scripts | grep -q '\.brisk\.js"'; then
  echo "test files would be published" >&2
  exit 1
fi
echo "ready to release"
