#!/usr/bin/env node
//
// Rewrites bucket/monospace.json to a released version of monospace.
//
// Usage:
//   node scripts/update-manifest.mjs <version> <windows-sha256> [file]
//
// `scripts/update-monospace.sh` calls it with the release's version and the digest of the Windows
// archive; the path is optional so a test can point it at a copy.
//
// Design notes
//
// **The manifest is JSON, and `sed` cannot tell an indentation from a depth.** The concrete value in
// `architecture.64bit.extract_dir` and the `$version` template in `autoupdate.architecture.64bit`
// are one level apart, which a pattern anchored to indentation reads as the same key. Rewriting the
// keys by name is the version of this that survives the next architecture, `arm64` included.
//
// **Every value comes from tools/manifests.mjs.** The URL, the checksum URL and the extraction
// directory are written by the module that the gate checks them against, so the manifest and its
// check are one definition instead of two that can drift.
//
// **It rewrites values, never the shape.** The file is read, the keys below are assigned, and it is
// written back with the same two-space layout, key order and trailing newline. What it does not do
// is add or remove a key: a schema change is a change to this file and to `tools/manifests.mjs`.
//
// **It keeps the `$version` templates.** `autoupdate` is what Scoop runs on a version it finds by
// itself, so its URLs and its extraction directory are written with `$version` where the concrete
// block has the release. Freezing them to the current release is the failure the gate's
// `idempotent` step exists to catch.

import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { assetUrl, BUCKET_PATH, checksumUrl, extractDir, TARGETS } from "../tools/manifests.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const WINDOWS_TARGET = "x86_64-pc-windows-msvc";
const VERSION = /^\d+\.\d+\.\d+$/;
const SHA256 = /^[0-9a-f]{64}$/;

function fail(message) {
  console.error(`update-manifest: ${message}`);
  process.exit(1);
}

const [version, hash, file = path.join(ROOT, BUCKET_PATH)] = process.argv.slice(2);

if (version === undefined || hash === undefined) {
  fail("expected <version> <windows-sha256> [file]");
}
if (!VERSION.test(version)) {
  fail(`expected a version like 0.1.5, got '${version}'`);
}
if (!SHA256.test(hash)) {
  fail(`expected a lowercase SHA-256 digest, got '${hash}'`);
}
if (!TARGETS.some((entry) => entry.target === WINDOWS_TARGET)) {
  fail(`${WINDOWS_TARGET} is not one of the release targets`);
}

/** The same URL with the release's version replaced by the `$version` Scoop substitutes. */
function template(url) {
  return url.split(version).join("$version");
}

const bucket = JSON.parse(readFileSync(file, "utf8"));
const windows = bucket.architecture?.["64bit"];
const update = bucket.autoupdate?.architecture?.["64bit"];

if (
  windows === null ||
  typeof windows !== "object" ||
  update === null ||
  typeof update !== "object"
) {
  fail(`${file}: no architecture.64bit block in the manifest and in its autoupdate`);
}

bucket.version = version;
windows.url = assetUrl(version, WINDOWS_TARGET);
windows.hash = hash;
windows.extract_dir = extractDir(version);
update.url = template(assetUrl(version, WINDOWS_TARGET));
update.hash = { url: template(checksumUrl(version, WINDOWS_TARGET)) };
update.extract_dir = template(extractDir(version));

writeFileSync(file, `${JSON.stringify(bucket, null, 2)}\n`);
