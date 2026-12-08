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

if [[ $# -lt 1 || $# -gt 2 || "$1" == "-h" || "$1" == "--help" ]]; then
  usage
  exit 0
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
cleanup() {
  if [[ -n "${downloads}" ]]; then
    rm -rf "${downloads}"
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

# Rewrites the formula. The version, every asset name and every checksum live on lines of their own
# in that file, so one pass over the lines keeps the layout and the comments untouched.
update_formula() {
  local tmp
  tmp="$(mktemp)"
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
      if (line ~ /^[[:space:]]*version "/) {
        sub(/version "[^"]*"/, "version \"" version "\"", line)
      }
      print line
    }
  ' "${formula}" >"${tmp}"
  mv "${tmp}" "${formula}"
}

# Rewrites the manifest. `sed` is used instead of `jq` so the file keeps its hand-written layout;
# the keys it touches are the ones the schema pins, and none of them appears twice. The pattern for
# each key starts at whatever indentation the key has, so moving `extract_dir` from the autoupdate's
# root into `autoupdate.architecture.64bit` does not need a second edit here. The `extract_dir`
# pattern also requires a digit after `monospace-v`, which is what separates the concrete value in
# `architecture` from the `$version` template in `autoupdate`.
update_manifest() {
  local tmp windows_sum=""
  local i
  for i in "${!targets[@]}"; do
    if [[ "${targets[i]}" == "x86_64-pc-windows-msvc" ]]; then
      windows_sum="${checksums[i]}"
    fi
  done

  tmp="$(mktemp)"
  sed -E \
    -e "s|releases/download/v[0-9][0-9.]*/|releases/download/v${version}/|g" \
    -e "s|monospace-v[0-9][0-9.]*-x86_64-pc-windows-msvc\\.zip|monospace-v${version}-x86_64-pc-windows-msvc.zip|g" \
    -e "s|^([[:space:]]*\"version\": \")[^\"]*(\")|\1${version}\2|" \
    -e "s|^([[:space:]]*\"extract_dir\": \"monospace-v)[0-9][0-9.]*(-x86_64-pc-windows-msvc\")|\1${version}\2|" \
    -e "s|^([[:space:]]*\"hash\": \")[0-9a-fA-F]*(\")|\1${windows_sum}\2|" \
    "${manifest}" >"${tmp}"
  mv "${tmp}" "${manifest}"
}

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
