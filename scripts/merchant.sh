#!/usr/bin/env bash
# From a clean clone, install missing project tools, then exercise both sides.
# No account funding, external wallet, or Stellar writes in this command.
set -euo pipefail
cd "$(dirname "$0")/.."
if [[ $# -ne 0 ]]; then
  echo 'For live testnet use the separate workshop command. See integration/README.md.' >&2
  exit 2
fi
node -e "if (Number(process.versions.node.split('.')[0]) < 24) throw Error('Use Node 24 or later')"
mkdir -p .local
if [[ ! -x node_modules/.bin/tsx || ! -x node_modules/.bin/playwright ]]; then npm ci; fi
if ! node --input-type=module -e 'import {chromium} from "playwright"; const b=await chromium.launch();await b.close()' 2>/dev/null; then
  node_modules/.bin/playwright install --only-shell chromium
fi
py=.local/pretix-env/bin/python
if [[ ! -x "$py" ]]; then
  command -v uv >/dev/null || { echo 'Install uv to provision Python 3.12. See integration/README.md.' >&2; exit 1; }
  uv venv --python 3.12 .local/pretix-env
fi
if ! "$py" -c 'import pretix, pretix_pigeonhole; assert pretix.__version__ == "2026.10.2"' 2>/dev/null; then
  uv pip install --python "$py" -e integration
fi
export PRETIX_CONFIG_FILE="$PWD/integration/pretix.cfg"
export DATA_DIR="$PWD/.local/pretix-data"
export DYLD_FALLBACK_LIBRARY_PATH="${DYLD_FALLBACK_LIBRARY_PATH:-/opt/homebrew/lib}"
mkdir -p "$DATA_DIR"
echo '1/3  Rehearsing a wallet checkout across two process restarts'
npm run workshop
echo '2/3  Verifying the saved Stellar testnet purchase and merchant refund'
node --import tsx --test tests/merchant-proof.test.ts tests/judge.test.ts
echo '3/3  Running both imports against temporary pretix orders'
"$py" -m pretix test integration.test_checkout integration.test_strict integration.test_settlement integration.test_sandbox
echo 'Passed. No new public payments. See integration/README.md for a separate live setup.'
