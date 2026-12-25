#!/usr/bin/env bash
set -euo pipefail
# Linux x64 GitHub runners only. Validate the release before extracting.
cd "${RUNNER_TEMP:?}"
curl -fsSL --retry 3 -o stellar.tar.gz https://github.com/stellar/stellar-cli/releases/download/v30.0.1/stellar-cli-30.0.1-x86_64-unknown-linux-gnu.tar.gz
echo '48c70074020e09af0a3ebbd2bf62d53c9aec47935e49a112d3cd90fb4e37658f  stellar.tar.gz' | sha256sum -c -
mkdir stellar-bin
tar -xzf stellar.tar.gz -C stellar-bin
dirname "$(find "$PWD/stellar-bin" -name stellar -type f -print -quit)" >> "$GITHUB_PATH"
