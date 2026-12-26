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
echo 'dc06fd96c4e203915ef97b9a8486e29ccf96207eec4a5aa1418aa0ae56ad5120  public/pigeonhole.wasm' | shasum -a 256 -c -
