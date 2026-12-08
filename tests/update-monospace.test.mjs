// The updater is the only code that rewrites the manifests, so it is exercised against a temporary
// copy of the real tree rather than read. The checksums come from the manifests, which keeps every
// case offline and makes the expected result exact.

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";

import {
  assetName,
  BUCKET_PATH,
  FORMULA_PATH,
  manifestProblems,
  parseFormula,
  SCRIPT_PATH,
  TARGETS,
} from "../tools/manifests.mjs";
import {
  currentRelease,
  discard,
  ROOT,
  temporaryTree,
  writeChecksums,
} from "./helpers.mjs";

function run(tree, arguments_, cwd = tree) {
  return spawnSync(process.execPath, [path.join(tree, SCRIPT_PATH), ...arguments_], {
    cwd,
    encoding: "utf8",
  });
}

function withTree(body) {
  const directory = temporaryTree();
  try {
    return body(directory);
  } finally {
    discard(directory);
  }
}

function syntheticSums(version) {
  return new Map(
    TARGETS.map((entry) => [
      entry.target,
      createHash("sha256").update(`${entry.target}-${version}`).digest("hex"),
    ]),
  );
}

function assertUnchanged(directory) {
  for (const relative of [FORMULA_PATH, BUCKET_PATH]) {
    assert.equal(
      readFileSync(path.join(directory, relative), "utf8"),
      readFileSync(path.join(ROOT, relative), "utf8"),
      `${relative} must stay unchanged`,
    );
  }
}

function assertRewritten(directory, version, sums) {
  assert.deepEqual(manifestProblems(directory), []);

  const formula = parseFormula(readFileSync(path.join(directory, FORMULA_PATH), "utf8"));
  assert.equal(formula.version, version);
  assert.equal(formula.assets.length, 4);
  for (const asset of formula.assets) {
    const target = TARGETS.find((entry) => asset.url.includes(`-${entry.target}.`)).target;
    assert.equal(asset.sha256, sums.get(target), target);
    assert.ok(asset.url.includes(`/v${version}/`), asset.url);
    assert.ok(asset.url.includes(`monospace-v${version}-${target}.`), asset.url);
  }

  const bucket = JSON.parse(readFileSync(path.join(directory, BUCKET_PATH), "utf8"));
  assert.equal(bucket.version, version);
  assert.equal(bucket.architecture["64bit"].hash, sums.get("x86_64-pc-windows-msvc"));
  assert.ok(bucket.architecture["64bit"].url.includes(`/v${version}/`));
  assert.equal(
    bucket.architecture["64bit"].extract_dir,
    `monospace-v${version}-x86_64-pc-windows-msvc`,
  );
  assert.ok(
    bucket.autoupdate.architecture["64bit"].url.includes("$version"),
    "the autoupdate template must keep $version",
  );
  assert.equal(
    bucket.autoupdate.architecture["64bit"].extract_dir,
    "monospace-v$version-x86_64-pc-windows-msvc",
    "the autoupdate extract_dir must keep $version, beside the url it unwraps",
  );
  assert.ok(
    !("extract_dir" in bucket.autoupdate),
    "the autoupdate extract_dir belongs inside architecture.64bit",
  );
}

test("the updater leaves the current release byte-for-byte unchanged", () => {
  withTree((directory) => {
    const { version, sums } = currentRelease(directory);
    writeChecksums(directory, version, sums);

    const result = run(directory, [version, "sums"]);
    assert.equal(result.status, 0, result.stderr);
    assertUnchanged(directory);
  });
});

test("a new version rewrites every asset, passes the manifests check and is idempotent", () => {
  withTree((directory) => {
    const version = "9.9.9";
    const sums = syntheticSums(version);
    writeChecksums(directory, version, sums);

    const first = run(directory, [version, "sums"]);
    assert.equal(first.status, 0, first.stderr);
    assertRewritten(directory, version, sums);

    const formulaAfterFirst = readFileSync(path.join(directory, FORMULA_PATH), "utf8");
    const bucketAfterFirst = readFileSync(path.join(directory, BUCKET_PATH), "utf8");
    const second = run(directory, [version, "sums"]);
    assert.equal(second.status, 0, second.stderr);
    assert.equal(readFileSync(path.join(directory, FORMULA_PATH), "utf8"), formulaAfterFirst);
    assert.equal(readFileSync(path.join(directory, BUCKET_PATH), "utf8"), bucketAfterFirst);
  });
});

test("a v-prefixed version is accepted", () => {
  withTree((directory) => {
    const version = "9.9.8";
    const sums = syntheticSums(version);
    writeChecksums(directory, version, sums);

    const result = run(directory, [`v${version}`, "sums"]);
    assert.equal(result.status, 0, result.stderr);
    assertRewritten(directory, version, sums);
  });
});

test("the checksums directory is resolved against the working directory, not the tap root", () => {
  withTree((directory) => {
    const version = "9.9.7";
    const sums = syntheticSums(version);
    // The release workflow calls `node tap/tools/update-monospace.mjs v9.9.7 dist` from the root of
    // the main repository, so the tap root and the checksums directory are different trees.
    const mainCheckout = path.join(directory, "main-checkout");
    writeChecksums(mainCheckout, version, sums);

    const result = run(directory, [`v${version}`, "sums"], mainCheckout);
    assert.equal(result.status, 0, result.stderr);
    assertRewritten(directory, version, sums);
  });
});

test("a missing checksum file stops the updater without touching the manifests", () => {
  withTree((directory) => {
    const { version, sums } = currentRelease(directory);
    const sumsDirectory = writeChecksums(directory, version, sums);
    rmSync(path.join(sumsDirectory, `${assetName(version, TARGETS[0].target)}.sha256`));

    const result = run(directory, [version, "sums"]);
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /missing/);
    assertUnchanged(directory);
  });
});

test("a malformed digest stops the updater without touching the manifests", () => {
  withTree((directory) => {
    const { version, sums } = currentRelease(directory);
    const sumsDirectory = writeChecksums(directory, version, sums);
    const file = path.join(sumsDirectory, `${assetName(version, TARGETS[0].target)}.sha256`);
    writeFileSync(file, "not-a-digest\n");

    const result = run(directory, [version, "sums"]);
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /does not start with a SHA-256 digest/);
    assertUnchanged(directory);
  });
});

test("a two-part version is refused", () => {
  withTree((directory) => {
    const result = run(directory, ["9.9"]);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /expected a version like 0\.1\.5/);
  });
});

test("the usage is printed for --help", () => {
  withTree((directory) => {
    const result = run(directory, ["--help"]);
    assert.equal(result.status, 0);
    assert.match(result.stdout, /Usage:/);
  });
});

test("no arguments is a mistake and the exit code says so", () => {
  withTree((directory) => {
    const result = run(directory, []);
    assert.equal(result.status, 2);
    assert.match(result.stderr, /expected a version/);
    assert.match(result.stderr, /Usage:/);
  });
});

test("a third argument is a mistake and the exit code says so", () => {
  withTree((directory) => {
    const result = run(directory, ["9.9.9", "sums", "extra"]);
    assert.equal(result.status, 2);
    assert.match(result.stderr, /expected a version/);
  });
});
