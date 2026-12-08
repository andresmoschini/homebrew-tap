#!/usr/bin/env bash
#
# Updates Formula/monospace.rb and bucket/monospace.json to a released version of monospace.
#
# Usage:
#   ./scripts/update-monospace.sh <version> [dir]
#
#   <version>  A release version, with or without the leading `v` (for example 0.1.5 or v0.1.5).
#   [dir]      A directory holding the `<asset>.sha256` files of that release. When it is omitted,
#              the checksums are downloaded from the GitHub release with `gh`, falling back to
#              `curl` when `gh` is not installed.
#
# Every archive is expected to be published with a sibling `.sha256` file whose first field is the
# hexadecimal digest, which is how the release workflow of andresmoschini/monospace writes it.
#
# The script is idempotent: the same version and checksums always produce the same two files, so it
# can be re-run after a partial update. It is meant for a manual run and for the `tap` job of the
# release workflow in andresmoschini/monospace.

set -euo pipefail

readonly repository="andresmoschini/monospace"
readonly targets=(
  "aarch64-apple-darwin"
  "x86_64-apple-darwin"
  "x86_64-unknown-linux-gnu"
  "aarch64-unknown-linux-gnu"
  "x86_64-pc-windows-msvc"
)

usage() {
  awk 'NR > 1 && /^#/ { sub(/^# ?/, ""); print; next } NR > 1 { exit }' "${BASH_SOURCE[0]}"
}

die() {
  printf 'update-monospace: %s\n' "$*" >&2
  exit 1
}

# The extension of a target's asset, and the name of the archive it holds.
asset_extension() {
  case "$1" in
    x86_64-pc-windows-msvc) printf '%s' "zip" ;;
    *) printf '%s' "tar.gz" ;;
  esac
}

# Reads the digest out of a `.sha256` file, whose first field is the hash.
read_checksum() {
  local file="$1" digest
  digest="$(awk 'NR == 1 { print tolower($1); exit }' "$file")"
  [[ "${digest}" =~ ^[0-9a-f]{64}$ ]] ||
    die "${file} does not start with a SHA-256 digest"
  printf '%s' "${digest}"
}

if [[ "${1:-}" == "-h" || "${1:-}" == "--help" ]]; then
  usage
  exit 0
fi

# A caller that passes no version, or a third argument the script does not read, has made a mistake
# rather than found a bad release, so it leaves with 2 instead of the 1 the failures below use.
if [[ $# -lt 1 || $# -gt 2 ]]; then
  usage >&2
  printf 'update-monospace: expected a version and an optional directory of checksums; see --help\n' >&2
  exit 2
fi

version="${1#v}"
[[ "${version}" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]] ||
  die "expected a version like 0.1.5, got '$1'"

readonly version
readonly source_dir="${2:-}"
root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
readonly root
readonly formula="${root}/Formula/monospace.rb"
readonly manifest="${root}/bucket/monospace.json"

[[ -f "${formula}" ]] || die "missing ${formula}"
[[ -f "${manifest}" ]] || die "missing ${manifest}"
if [[ -n "${source_dir}" && ! -d "${source_dir}" ]]; then
  die "'${source_dir}' is not a directory"
fi

# Downloads the checksum files of the release when no directory was given, so the manual run needs
# nothing but the version.
downloads=""
formula_tmp=""
cleanup() {
  if [[ -n "${downloads}" ]]; then
    rm -rf "${downloads}"
  fi
  if [[ -n "${formula_tmp}" ]]; then
    rm -f "${formula_tmp}"
  fi
}
trap cleanup EXIT

# The checksums, in the order of `targets`, plus the lookup the formula pass takes.
checksums=()
lookup=""
for target in "${targets[@]}"; do
  asset="monospace-v${version}-${target}.$(asset_extension "${target}")"
  checksum_file="${asset}.sha256"

  if [[ -n "${source_dir}" ]]; then
    file="${source_dir}/${checksum_file}"
    [[ -f "${file}" ]] || die "missing ${file}"
  else
    if [[ -z "${downloads}" ]]; then
      downloads="$(mktemp -d)"
    fi
    file="${downloads}/${checksum_file}"
    if command -v gh >/dev/null 2>&1; then
      gh release download "v${version}" --repo "${repository}" \
        --pattern "${checksum_file}" --dir "${downloads}" --clobber ||
        die "could not download ${checksum_file} from ${repository}"
    else
      curl -fsSL \
        "https://github.com/${repository}/releases/download/v${version}/${checksum_file}" \
        -o "${file}" ||
        die "could not download ${checksum_file} from ${repository}"
    fi
  fi

  checksum="$(read_checksum "${file}")"
  checksums+=("${checksum}")
  lookup="${lookup}${target}=${checksum} "
done

# Rewrites the formula. Every asset name and every checksum live on lines of their own in that file,
# and the version is inside every asset name, so one pass over the lines keeps the layout and the
# comments untouched. There is no `version` line to keep in step: Homebrew reads the version from
# the url, and `brew audit --strict` refuses a line that repeats it.
update_formula() {
  formula_tmp="$(mktemp)"
  awk -v version="${version}" -v lookup="${lookup}" '
    BEGIN {
      count = split(lookup, pairs, " ")
      for (i = 1; i <= count; i++) {
        split(pairs[i], pair, "=")
        sum[pair[1]] = pair[2]
      }
      pattern = "monospace-v[0-9][0-9.]*-(aarch64-apple-darwin|x86_64-apple-darwin|" \
                "x86_64-unknown-linux-gnu|aarch64-unknown-linux-gnu|x86_64-pc-windows-msvc)" \
                "\\.(tar\\.gz|zip)"
    }
    {
      line = $0
      # The tag in `releases/download/v<version>/` is the version too, and it is not part of the
      # asset name the pattern below rewrites.
      if (line ~ /releases\/download\/v[0-9][0-9.]*\//) {
        sub(/releases\/download\/v[0-9][0-9.]*\//, "releases/download/v" version "/", line)
      }
      if (match(line, pattern)) {
        asset = substr(line, RSTART, RLENGTH)
        target = asset
        sub(/^monospace-v[0-9][0-9.]*-/, "", target)
        sub(/\.(tar\.gz|zip)$/, "", target)
        extension = (target == "x86_64-pc-windows-msvc") ? ".zip" : ".tar.gz"
        line = substr(line, 1, RSTART - 1) "monospace-v" version "-" target extension \
               substr(line, RSTART + RLENGTH)
        current = target
      }
      if (current != "" && line ~ /^[[:space:]]*sha256 "/) {
        sub(/sha256 "[0-9a-fA-F]*"/, "sha256 \"" sum[current] "\"", line)
        current = ""
      }
      print line
    }
  ' "${formula}" >"${formula_tmp}"
  mv "${formula_tmp}" "${formula}"
  formula_tmp=""
  # `mktemp` creates a file only its owner can read, and `mv` carries that mode over. The formula is
  # a tracked file that other tools read, so it goes back to the mode of the rest of the tree.
  chmod 644 "${formula}"
}

# The manifest is JSON, and `sed` cannot tell an indentation from a depth: the concrete value in
# `architecture.64bit.extract_dir` and the `$version` template one level down looked identical to a
# pattern that started at the same indentation. `scripts/update-manifest.mjs` rewrites the keys by
# name, with the URLs `tools/manifests.mjs` defines, so the file cannot disagree with its check.
update_manifest() {
  local windows_sum=""
  local i
  for i in "${!targets[@]}"; do
    if [[ "${targets[i]}" == "x86_64-pc-windows-msvc" ]]; then
      windows_sum="${checksums[i]}"
    fi
  done

  node "${root}/scripts/update-manifest.mjs" "${version}" "${windows_sum}"
}

command -v node >/dev/null 2>&1 ||
  die "node is not on PATH; it rewrites the manifest, and .nvmrc pins the version"

update_formula
update_manifest

# A tag left behind by a pattern that matched too little would install an archive of the previous
# release under the new version, so the script refuses to finish with one in place.
if stale="$(grep -REn "releases/download/v[0-9][0-9.]*/" "${formula}" "${manifest}" |
  grep -v "releases/download/v${version}/")"; then
  die "a stale release tag is still in place: ${stale}"
fi

printf 'monospace %s\n' "${version}"
for i in "${!targets[@]}"; do
  printf '  %-28s %s\n' "${targets[i]}" "${checksums[i]}"
done
printf 'Updated %s and %s\n' "${formula#"${root}/"}" "${manifest#"${root}/"}"
