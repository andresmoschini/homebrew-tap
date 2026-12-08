// The manifest rewrite is the one place a value can reach the wrong depth, so the helper is run
// against a copy of the file and read back as JSON. The shell script's own tests exercise it
// through the script; these hold it to the shape on its own.

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";

import { BUCKET_PATH } from "../tools/manifests.mjs";
import { discard, ROOT, temporaryTree } from "./helpers.mjs";

const HELPER = path.join(ROOT, "scripts", "update-manifest.mjs");
const WINDOWS = "x86_64-pc-windows-msvc";
const DIGEST = "a".repeat(64);

function run(file, arguments_) {
  return spawnSync(process.execPath, [HELPER, ...arguments_, file], { encoding: "utf8" });
}

function withManifest(body) {
  const directory = temporaryTree();
  try {
    return body(path.join(directory, BUCKET_PATH));
  } finally {
    discard(directory);
  }
}

test("a new version reaches every value the manifest owns", () => {
  withManifest((file) => {
    const result = run(file, ["9.9.9", DIGEST]);
    assert.equal(result.status, 0, result.stderr);

    const bucket = JSON.parse(readFileSync(file, "utf8"));
    assert.equal(bucket.version, "9.9.9");
    assert.equal(bucket.architecture["64bit"].hash, DIGEST);
    assert.equal(
      bucket.architecture["64bit"].url,
      `https://github.com/andresmoschini/monospace/releases/download/v9.9.9/monospace-v9.9.9-${WINDOWS}.zip`,
    );
    assert.equal(bucket.architecture["64bit"].extract_dir, `monospace-v9.9.9-${WINDOWS}`);

    const update = bucket.autoupdate.architecture["64bit"];
    assert.equal(
      update.url,
      "https://github.com/andresmoschini/monospace/releases/download/v$version/monospace-v$version-" +
        `${WINDOWS}.zip`,
      "the autoupdate url must keep $version",
    );
    assert.equal(update.hash.url, `${update.url}.sha256`);
    assert.equal(update.extract_dir, `monospace-v$version-${WINDOWS}`);
    assert.ok(!("extract_dir" in bucket.autoupdate), "nothing is written at the autoupdate root");
  });
});

test("a version that is not three parts is refused", () => {
  withManifest((file) => {
    const before = readFileSync(file, "utf8");
    const result = run(file, ["9.9", DIGEST]);
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /expected a version like 0\.1\.5/);
    assert.equal(readFileSync(file, "utf8"), before, "a refused run must not touch the manifest");
  });
});

test("a digest that is not a sha256 is refused", () => {
  withManifest((file) => {
    const result = run(file, ["9.9.9", "abc"]);
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /expected a lowercase SHA-256 digest/);
  });
});
