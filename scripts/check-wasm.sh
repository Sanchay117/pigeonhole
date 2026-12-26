#!/usr/bin/env bash
set -euo pipefail
export PATH="$(dirname "$(rustup which cargo)"):$PATH"
rustc --version | grep -F 'rustc 1.99.1 '
cli="${STELLAR_CLI:-stellar}"
"$cli" --version | grep -F 'stellar 30.0.1 '
out="$(mktemp -d)"
"$cli" contract build --manifest-path contract/Cargo.toml --out-dir "$out"
git diff --exit-code -- contract/Cargo.lock
cmp public/pigeonhole.wasm "$out/pigeonhole.wasm"
echo '5fe19be53eb9501b4342be4096b330f82a1ce7a924c5f54994fcdb0d6ffe7a6f  public/pigeonhole.wasm' | shasum -a 256 -c -
