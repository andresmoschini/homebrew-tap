#!/usr/bin/env bash
#
# Installs the tools the quality gate runs on a GitHub Actions runner.
#
# The repository's CI and the `tap` job of the release workflow in andresmoschini/monospace both
# call this script, so a release runs the same gate with the same tools as the CI that follows it.
# A release therefore fails before its commit rather than pushing one CI would reject.
#
# The runner image provides Node (from .nvmrc), Go, Ruby, bash and sudo. This installs shellcheck,
# shfmt and actionlint, then the Node tooling from package-lock.json.
#
# The caller passes GITHUB_TOKEN: the editorconfig-checker wrapper reads it to download its binary,
# and without it that download shares the anonymous release API rate limit of the runner's address.

set -euo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
readonly root

# `go install` writes to this directory, which a fresh runner does not have on PATH yet.
go_bin="$(go env GOPATH)/bin"
export PATH="${go_bin}:${PATH}"
if [[ -n "${GITHUB_PATH:-}" ]]; then
  printf '%s\n' "${go_bin}" >>"${GITHUB_PATH}"
fi

if ! command -v shellcheck >/dev/null 2>&1; then
  sudo apt-get update
  sudo apt-get install -y shellcheck
fi

if ! command -v shfmt >/dev/null 2>&1; then
  go install mvdan.cc/sh/v3/cmd/shfmt@v3.15.0
fi

if ! command -v actionlint >/dev/null 2>&1; then
  go install github.com/rhysd/actionlint/cmd/actionlint@v1.7.12
fi

cd "${root}"
node tools/gate.mjs setup
