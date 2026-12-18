#!/usr/bin/env bash
# Build script for Cloudflare's Git integration (Workers Builds), the same
# shape as kottonmouth's: the Cloudflare build image has no Nix, so the
# dashboard runs this instead of `nix build`.
#
# Dashboard configuration:
#   Root directory:  (blank)
#   Build command:   bash scripts/cloudflare-build.sh
#   Deploy command:  npx wrangler deploy
#
# wrangler.jsonc serves dist/ as static assets, so the deploy fails if this
# has not run first.

set -euo pipefail

npm ci
npm run build

test -f dist/index.html
test -f dist/support/index.html
test -f dist/_redirects
