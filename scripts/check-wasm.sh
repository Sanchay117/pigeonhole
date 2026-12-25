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
echo '8eb977cfb7994137b2af5eb810457137940db96ea1666193fdcb33758496a0d8  public/pigeonhole.wasm' | shasum -a 256 -c -
