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
echo '7227996822269e305483f5a6db0a6fc7adb862f84306ff63e78a5ca1787ae2c5  public/pigeonhole.wasm' | shasum -a 256 -c -
