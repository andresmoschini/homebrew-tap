#!/usr/bin/env node
//
// Updates Formula/monospace.rb and bucket/monospace.json to a released version of monospace.
//
// Usage:
//   node tools/update-monospace.mjs <version> [checksums-dir]
//
//   <version>        A release version, with or without the leading `v` (for example 0.1.5 or
//                    v0.1.5).
//   [checksums-dir]  A directory holding the `<asset>.sha256` files of that release. When it is
//                    omitted, the checksums are downloaded from the GitHub release over HTTPS.
//
// Every archive is expected to be published with a sibling `.sha256` file whose first field is the
// hexadecimal digest, which is how the release workflow of andresmoschini/monospace writes it.
//
// The script is idempotent: the same version and checksums always produce the same two files, so it
// can be re-run after a partial update. It is meant for a manual run and for the `tap` job of the
// release workflow in andresmoschini/monospace.
//
// Design notes
//
// **The manifests come from the module the gate checks them against.** `renderFormula` and
// `updateScoopManifest` live in `tools/manifests.mjs`, beside the targets and the URLs, so the
// writer and the reader cannot drift into two definitions of the same release.
//
// **The repository root comes from this file, not from the current directory.** The release
// workflow calls `node tap/tools/update-monospace.mjs "${GITHUB_REF_NAME}" dist` from the root of
// the main repository, so a checksums directory is resolved against `process.cwd()` while the two
// manifests are resolved against the tap checkout this file belongs to.
//
// **Nothing is written until every checksum is in hand.** A missing or malformed digest leaves both
// manifests exactly as they were, which keeps a failed run from installing one release under
// another's name.

import { readFileSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import {
  assetName,
  BUCKET_PATH,
  checksumUrl,
  FORMULA_PATH,
  renderFormula,
  TARGETS,
  updateScoopManifest,
} from "./manifests.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const VERSION = /^\d+\.\d+\.\d+$/;
const SHA256 = /^[0-9a-f]{64}$/;
const WINDOWS_TARGET = "x86_64-pc-windows-msvc";

function usageText() {
  return [
    "Usage:",
    "  node tools/update-monospace.mjs <version> [checksums-dir]",
    "",
    "  <version>        A release version, with or without the leading `v` (0.1.5 or v0.1.5).",
    "  [checksums-dir]  A directory holding the `<asset>.sha256` files of that release. When it is",
    "                   omitted, the checksums are downloaded from the GitHub release.",
    "",
    "The version and the five checksums rewrite Formula/monospace.rb and bucket/monospace.json.",
    "A missing or malformed checksum stops the run before either file is touched.",
    "",
  ].join("\n");
}

/** Reads the digest from the first field of the first line of a `.sha256` file. */
export function parseChecksum(text, source) {
  const firstLine = text.split(/\r?\n/, 1)[0] ?? "";
  const digest = firstLine.trim().split(/\s+/)[0]?.toLowerCase();
  if (typeof digest !== "string" || !SHA256.test(digest)) {
    throw new Error(`${source} does not start with a SHA-256 digest`);
  }
  return digest;
}

async function downloadChecksum(url) {
  let response;
  try {
    response = await fetch(url, { signal: AbortSignal.timeout(30_000) });
  } catch (error) {
    throw new Error(`could not download ${url}: ${error.message}`);
  }
  if (!response.ok) {
    throw new Error(`could not download ${url}: HTTP ${response.status}`);
  }
  return response.text();
}

async function readChecksums(version, checksumsDirectory) {
  const sums = new Map();

  for (const entry of TARGETS) {
    const name = assetName(version, entry.target);
    let source;
    let text;

    if (checksumsDirectory === null) {
      source = checksumUrl(version, entry.target);
      text = await downloadChecksum(source);
    } else {
      source = path.join(checksumsDirectory, `${name}.sha256`);
      try {
        text = readFileSync(source, "utf8");
      } catch (error) {
        if (error.code === "ENOENT") {
          throw new Error(`missing ${source}`);
        }
        throw new Error(`${source}: could not be read: ${error.message}`);
      }
    }

    sums.set(entry.target, parseChecksum(text, source));
  }

  return sums;
}

function resolveChecksumsDirectory(rawDirectory) {
  if (rawDirectory === undefined) {
    return null;
  }

  const directory = path.resolve(process.cwd(), rawDirectory);
  let stats;
  try {
    stats = statSync(directory);
  } catch {
    throw new Error(`'${rawDirectory}' is not a directory`);
  }
  if (!stats.isDirectory()) {
    throw new Error(`'${rawDirectory}' is not a directory`);
  }
  return directory;
}

export async function main(argv) {
  if (argv.length === 1 && (argv[0] === "-h" || argv[0] === "--help")) {
    process.stdout.write(usageText());
    return 0;
  }

  if (argv.length < 1 || argv.length > 2) {
    process.stderr.write(usageText());
    console.error(
      "update-monospace: expected a version and an optional directory of checksums; see --help",
    );
    return 2;
  }

  const rawVersion = argv[0];
  const version = rawVersion.replace(/^v/, "");
  if (!VERSION.test(version)) {
    console.error(`update-monospace: expected a version like 0.1.5, got '${rawVersion}'`);
    return 1;
  }

  try {
    const checksumsDirectory = resolveChecksumsDirectory(argv[1]);
    const sums = await readChecksums(version, checksumsDirectory);

    const bucketPath = path.join(ROOT, BUCKET_PATH);
    let currentManifest;
    try {
      currentManifest = JSON.parse(readFileSync(bucketPath, "utf8"));
    } catch (error) {
      throw new Error(`${BUCKET_PATH}: could not be read: ${error.message}`);
    }

    // Both strings are built before either file is written, so a validation failure inside the
    // renderers cannot leave the formula updated and the bucket stale.
    const formulaText = renderFormula(version, sums);
    const bucketText = `${JSON.stringify(
      updateScoopManifest(currentManifest, version, sums.get(WINDOWS_TARGET)),
      null,
      2,
    )}\n`;

    writeFileSync(path.join(ROOT, FORMULA_PATH), formulaText, "utf8");
    writeFileSync(bucketPath, bucketText, "utf8");

    console.log(`monospace ${version}`);
    for (const entry of TARGETS) {
      console.log(`  ${entry.target.padEnd(28)} ${sums.get(entry.target)}`);
    }
    console.log(`Updated ${FORMULA_PATH} and ${BUCKET_PATH}`);
    return 0;
  } catch (error) {
    console.error(`update-monospace: ${error.message}`);
    return 1;
  }
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  process.exitCode = await main(process.argv.slice(2));
}
