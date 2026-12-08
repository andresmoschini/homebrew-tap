// Fixtures the tests share: a temporary copy of the files the updater reads and writes, and the
// checksums the manifests already carry. Nothing here touches the repository.

import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  assetName,
  BUCKET_PATH,
  FORMULA_PATH,
  parseFormula,
  TARGETS,
  targetOfAssetUrl,
} from "../tools/manifests.mjs";

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const WINDOWS = "x86_64-pc-windows-msvc";

export function temporaryTree() {
  const directory = mkdtempSync(path.join(os.tmpdir(), "monospace-tap-test-"));
  // `tools` travels with the manifests because the updater derives its root from its own path and
  // imports the URLs from `tools/manifests.mjs`: the copy is the shape of the tree the script runs
  // in, not just the files it writes.
  for (const name of ["tools", "Formula", "bucket"]) {
    cpSync(path.join(ROOT, name), path.join(directory, name), { recursive: true });
  }
  return directory;
}

export function temporaryReadmeTree() {
  const directory = mkdtempSync(path.join(os.tmpdir(), "monospace-tap-readme-"));
  for (const name of ["README.md", "SETUP.md", "LICENSE", "AGENTS.md"]) {
    cpSync(path.join(ROOT, name), path.join(directory, name));
  }
  return directory;
}

export function discard(directory) {
  rmSync(directory, { recursive: true, force: true });
}

export function editFormula(directory, edit) {
  const file = path.join(directory, FORMULA_PATH);
  writeFileSync(file, edit(readFileSync(file, "utf8")));
}

export function editBucket(directory, edit) {
  const file = path.join(directory, BUCKET_PATH);
  const bucket = JSON.parse(readFileSync(file, "utf8"));
  edit(bucket);
  writeFileSync(file, `${JSON.stringify(bucket, null, 2)}\n`);
}

export function currentRelease(directory = ROOT) {
  const formula = parseFormula(readFileSync(path.join(directory, FORMULA_PATH), "utf8"));
  const bucket = JSON.parse(readFileSync(path.join(directory, BUCKET_PATH), "utf8"));
  const sums = new Map();

  for (const asset of formula.assets) {
    const target = targetOfAssetUrl(asset.url, formula.version);
    if (target !== null) {
      sums.set(target, asset.sha256);
    }
  }
  sums.set(WINDOWS, bucket.architecture["64bit"].hash);

  return { version: formula.version, sums };
}

export function writeChecksums(directory, version, sums) {
  const sumsDirectory = path.join(directory, "sums");
  mkdirSync(sumsDirectory, { recursive: true });
  for (const entry of TARGETS) {
    const name = assetName(version, entry.target);
    writeFileSync(
      path.join(sumsDirectory, `${name}.sha256`),
      `${sums.get(entry.target)}  ${name}\n`,
    );
  }
  return sumsDirectory;
}
