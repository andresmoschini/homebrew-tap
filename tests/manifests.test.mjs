// What the manifests check is for: each mutation below is a way the two files can drift apart
// while both still parse, and every one of them has to be reported.

import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";

import { readmeProblems } from "../tools/checks.mjs";
import {
  assetUrl,
  BUCKET_PATH,
  FORMULA_PATH,
  manifestProblems,
  renderFormula,
  updateScoopManifest,
} from "../tools/manifests.mjs";
import {
  currentRelease,
  discard,
  editBucket,
  editFormula,
  ROOT,
  temporaryReadmeTree,
  temporaryTree,
} from "./helpers.mjs";

function problemsAfter(mutate) {
  const directory = temporaryTree();
  try {
    mutate(directory);
    return manifestProblems(directory);
  } finally {
    discard(directory);
  }
}

function includes(problems, fragment) {
  return problems.some((problem) => problem.includes(fragment));
}

test("the repository's own manifests are consistent", () => {
  assert.deepEqual(manifestProblems(ROOT), []);
});

test("a version that disagrees between the formula and the bucket is refused", () => {
  const problems = problemsAfter((directory) => {
    editBucket(directory, (bucket) => {
      bucket.version = "9.9.9";
    });
  });

  assert.ok(includes(problems, "disagrees with the formula's"), problems.join("\n"));
});

test("a window hash that is not a sha256 is refused", () => {
  const problems = problemsAfter((directory) => {
    editBucket(directory, (bucket) => {
      bucket.architecture["64bit"].hash = "abc";
    });
  });

  assert.ok(includes(problems, "hash is not 64 lowercase hex"), problems.join("\n"));
});

test("a window hash shared with a formula asset is refused", () => {
  const problems = problemsAfter((directory) => {
    const { sums } = currentRelease(directory);
    const shared = sums.get("aarch64-apple-darwin");
    editBucket(directory, (bucket) => {
      bucket.architecture["64bit"].hash = shared;
    });
  });

  assert.ok(includes(problems, "the Windows hash is the same as"), problems.join("\n"));
});

test("a wrong extract_dir is refused", () => {
  const problems = problemsAfter((directory) => {
    editBucket(directory, (bucket) => {
      bucket.architecture["64bit"].extract_dir = "monospace";
    });
  });

  assert.ok(includes(problems, "extract_dir must be"), problems.join("\n"));
});

test("an autoupdate template that names another asset is refused", () => {
  const problems = problemsAfter((directory) => {
    editBucket(directory, (bucket) => {
      bucket.autoupdate.architecture["64bit"].url =
        "https://github.com/andresmoschini/monospace/releases/download/v$version/other.zip";
    });
  });

  assert.ok(includes(problems, "autoupdate url does not describe"), problems.join("\n"));
});

test("a checkver that watches another repository is refused", () => {
  const problems = problemsAfter((directory) => {
    editBucket(directory, (bucket) => {
      bucket.checkver.github = "https://github.com/andresmoschini/other";
    });
  });

  assert.ok(includes(problems, "checkver.github must be"), problems.join("\n"));
});

test("a checkver regex is refused, because Scoop's GitHub default reads the tag", () => {
  const problems = problemsAfter((directory) => {
    editBucket(directory, (bucket) => {
      bucket.checkver.regex = "v([\\d.]+)";
    });
  });

  assert.ok(includes(problems, "checkver carries a regex"), problems.join("\n"));
});

test("an extract_dir at the autoupdate root is refused", () => {
  const problems = problemsAfter((directory) => {
    editBucket(directory, (bucket) => {
      bucket.autoupdate.extract_dir = "monospace-v$version-x86_64-pc-windows-msvc";
    });
  });

  assert.ok(includes(problems, "autoupdate.extract_dir belongs inside"), problems.join("\n"));
});

test("an autoupdate extract_dir that lost the version is refused", () => {
  const problems = problemsAfter((directory) => {
    editBucket(directory, (bucket) => {
      bucket.autoupdate.architecture["64bit"].extract_dir = "monospace";
    });
  });

  assert.ok(includes(problems, "extract_dir does not use $version"), problems.join("\n"));
});

test("an autoupdate extract_dir frozen to a literal version is refused", () => {
  const problems = problemsAfter((directory) => {
    editBucket(directory, (bucket) => {
      bucket.autoupdate.architecture["64bit"].extract_dir =
        bucket.architecture["64bit"].extract_dir;
    });
  });

  assert.ok(includes(problems, "extract_dir does not use $version"), problems.join("\n"));
});

test("an autoupdate extract_dir that names another directory is refused", () => {
  const problems = problemsAfter((directory) => {
    editBucket(directory, (bucket) => {
      bucket.autoupdate.architecture["64bit"].extract_dir = "monospace-v$version";
    });
  });

  assert.ok(includes(problems, "extract_dir does not follow the version"), problems.join("\n"));
});

test("an autoupdate hash url frozen to a literal version is refused", () => {
  const problems = problemsAfter((directory) => {
    editBucket(directory, (bucket) => {
      bucket.autoupdate.architecture["64bit"].hash.url =
        `${bucket.architecture["64bit"].url}.sha256`;
    });
  });

  assert.ok(includes(problems, "autoupdate hash url does not use $version"), problems.join("\n"));
});

test("a description that disagrees with the formula is refused", () => {
  const problems = problemsAfter((directory) => {
    editBucket(directory, (bucket) => {
      bucket.description = "Something else";
    });
  });

  assert.ok(includes(problems, "description disagrees"), problems.join("\n"));
});

test("a formula description that is not the canonical one is refused", () => {
  const problems = problemsAfter((directory) => {
    editFormula(directory, (text) => text.replace(/^\s*desc "[^"]*"$/m, '  desc "Something else"'));
  });

  assert.ok(includes(problems, "desc must be"), problems.join("\n"));
});

test("a formula target that appears twice is refused", () => {
  const problems = problemsAfter((directory) => {
    const { version } = currentRelease(directory);
    editFormula(directory, (text) =>
      text.replace(
        `monospace-v${version}-aarch64-apple-darwin`,
        `monospace-v${version}-x86_64-apple-darwin`,
      ),
    );
  });

  assert.ok(includes(problems, "a second asset for x86_64-apple-darwin"), problems.join("\n"));
  assert.ok(includes(problems, "no asset for aarch64-apple-darwin"), problems.join("\n"));
});

test("a formula that names its version is refused, because the url already does", () => {
  const problems = problemsAfter((directory) => {
    const { version } = currentRelease(directory);
    editFormula(directory, (text) =>
      text.replace(/^(\s*)license "MIT"$/m, `$1version "${version}"\n$1license "MIT"`),
    );
  });

  assert.ok(includes(problems, "a version line"), problems.join("\n"));
  assert.ok(includes(problems, "brew audit --strict"), problems.join("\n"));
});

test("an asset of a version the rest of the formula is not on is refused", () => {
  let version;
  let bumped;
  const problems = problemsAfter((directory) => {
    ({ version } = currentRelease(directory));
    bumped = version.replace(/\.(\d+)$/, (_, patch) => `.${Number(patch) + 1}`);
    editFormula(directory, (text) =>
      text.replace(
        `releases/download/v${version}/monospace-v${version}-aarch64-apple-darwin`,
        `releases/download/v${bumped}/monospace-v${bumped}-aarch64-apple-darwin`,
      ),
    );
  });

  assert.ok(includes(problems, `is an asset of v${version}`), problems.join("\n"));
  assert.ok(includes(problems, `the formula's other assets are v${bumped}`), problems.join("\n"));
});

test("an asset with no sha256 is refused", () => {
  const problems = problemsAfter((directory) => {
    editFormula(directory, (text) => text.replace(/^[ \t]*sha256 "[0-9a-f]{64}"[ \t]*\n/m, ""));
  });

  assert.ok(includes(problems, "has no sha256"), problems.join("\n"));
});

test("a placeholder checksum is refused", () => {
  const problems = problemsAfter((directory) => {
    editBucket(directory, (bucket) => {
      bucket.architecture["64bit"].hash = "REPLACE_WITH_SHA256";
    });
  });

  assert.ok(includes(problems, "REPLACE_WITH_SHA256 placeholder"), problems.join("\n"));
});

test("a formula that carries the Windows archive is refused", () => {
  const problems = problemsAfter((directory) => {
    const { version } = currentRelease(directory);
    editFormula(directory, (text) =>
      text.replace(
        `monospace-v${version}-aarch64-apple-darwin.tar.gz`,
        `monospace-v${version}-x86_64-pc-windows-msvc.zip`,
      ),
    );
  });

  assert.ok(includes(problems, "belongs in the Scoop bucket"), problems.join("\n"));
});

test("a README without the install commands is refused", () => {
  const directory = temporaryReadmeTree();
  try {
    assert.deepEqual(readmeProblems(directory), []);
    const file = path.join(directory, "README.md");
    writeFileSync(
      file,
      readFileSync(file, "utf8").replace(
        "scoop install andresmoschini/monospace",
        "scoop install nope",
      ),
    );
    const problems = readmeProblems(directory);
    assert.ok(
      includes(problems, "missing `scoop install andresmoschini/monospace`"),
      problems.join("\n"),
    );
  } finally {
    discard(directory);
  }
});

test("a README link that points nowhere is refused", () => {
  const directory = temporaryReadmeTree();
  try {
    const file = path.join(directory, "README.md");
    writeFileSync(file, `${readFileSync(file, "utf8")}\n[missing](nope.md)\n`);
    const problems = readmeProblems(directory);
    assert.ok(includes(problems, "link target nope.md does not exist"), problems.join("\n"));
  } finally {
    discard(directory);
  }
});

const NON_WINDOWS = [
  "aarch64-apple-darwin",
  "x86_64-apple-darwin",
  "aarch64-unknown-linux-gnu",
  "x86_64-unknown-linux-gnu",
];

const WINDOWS = "x86_64-pc-windows-msvc";

function digest(seed) {
  return createHash("sha256").update(seed).digest("hex");
}

function digests(version) {
  return new Map(NON_WINDOWS.map((target) => [target, digest(`${target}-${version}`)]));
}

function repositoryBucket() {
  return JSON.parse(readFileSync(path.join(ROOT, BUCKET_PATH), "utf8"));
}

test("renderFormula reproduces the repository formula byte for byte", () => {
  const { version, sums } = currentRelease(ROOT);
  assert.equal(renderFormula(version, sums), readFileSync(path.join(ROOT, FORMULA_PATH), "utf8"));
});

test("renderFormula writes a new version without a version line", () => {
  const version = "9.9.9";
  const text = renderFormula(version, digests(version));

  assert.match(text, /releases\/download\/v9\.9\.9\//);
  assert.ok(!/^\s*version\s+"/m.test(text), "the url is the only place the version is written");
  for (const fragment of [
    "  on_macos do",
    "    on_arm do",
    "    on_intel do",
    "  on_linux do",
    "  def install",
    '    bin.install "monospace"',
    "  test do",
    '    assert_match "usage: monospace [path]",',
  ]) {
    assert.ok(text.includes(fragment), `missing ${JSON.stringify(fragment)}`);
  }
  assert.ok(text.endsWith("\n"), "the formula ends with a newline");
  assert.ok(!text.includes("\r"), "the formula uses LF");
});

test("renderFormula accepts a plain object as well as a Map", () => {
  const version = "9.9.9";
  const map = digests(version);
  assert.equal(renderFormula(version, Object.fromEntries(map)), renderFormula(version, map));
});

test("renderFormula rejects a malformed version", () => {
  assert.throws(() => renderFormula("9.9", digests("9.9.9")), /expected a version like/);
});

test("renderFormula rejects a missing digest", () => {
  const sums = digests("9.9.9");
  sums.delete("x86_64-apple-darwin");
  assert.throws(
    () => renderFormula("9.9.9", sums),
    /expected a lowercase SHA-256 digest for x86_64-apple-darwin/,
  );
});

test("renderFormula rejects a malformed digest", () => {
  const sums = digests("9.9.9");
  sums.set("aarch64-apple-darwin", "ABC");
  assert.throws(
    () => renderFormula("9.9.9", sums),
    /expected a lowercase SHA-256 digest for aarch64-apple-darwin/,
  );
});

test("updateScoopManifest updates only the four release values", () => {
  const original = repositoryBucket();
  const version = "9.9.9";
  const hash = digest(`windows-${version}`);
  const updated = updateScoopManifest(original, version, hash);

  assert.equal(updated.version, version);
  const windows = updated.architecture["64bit"];
  assert.equal(windows.url, assetUrl(version, WINDOWS));
  assert.equal(windows.hash, hash);
  assert.equal(windows.extract_dir, `monospace-v${version}-${WINDOWS}`);

  assert.equal(updated.description, original.description);
  assert.equal(updated.homepage, original.homepage);
  assert.equal(updated.license, original.license);
  assert.equal(updated.bin, original.bin);
  assert.deepEqual(updated.checkver, original.checkver);
  assert.deepEqual(updated.autoupdate, original.autoupdate);
  assert.ok(!("extract_dir" in updated.autoupdate), "the autoupdate root stays empty");
});

test("updateScoopManifest preserves the key order of the manifest", () => {
  const original = repositoryBucket();
  const updated = updateScoopManifest(original, "9.9.9", digest("windows-9.9.9"));

  assert.deepEqual(Object.keys(updated), Object.keys(original));
  assert.deepEqual(
    Object.keys(updated.architecture["64bit"]),
    Object.keys(original.architecture["64bit"]),
  );
});

test("updateScoopManifest keeps the autoupdate templates pointing at $version", () => {
  const original = repositoryBucket();
  const updated = updateScoopManifest(original, "9.9.9", digest("windows-9.9.9"));
  const update = updated.autoupdate.architecture["64bit"];

  assert.ok(update.url.includes("$version"));
  assert.ok(update.hash.url.includes("$version"));
  assert.ok(update.extract_dir.includes("$version"));
});

test("updateScoopManifest does not mutate the entry it is given", () => {
  const original = repositoryBucket();
  const snapshot = structuredClone(original);
  updateScoopManifest(original, "9.9.9", digest("windows-9.9.9"));
  assert.deepEqual(original, snapshot);
});

test("updateScoopManifest rejects invalid inputs", () => {
  const original = repositoryBucket();
  const hash = digest("windows-9.9.9");

  assert.throws(() => updateScoopManifest(original, "9.9", hash), /expected a version like/);
  assert.throws(
    () => updateScoopManifest(original, "9.9.9", "ABC"),
    /expected a lowercase SHA-256 digest/,
  );
  assert.throws(() => updateScoopManifest({}, "9.9.9", hash), /no architecture\.64bit/);
  assert.throws(() => updateScoopManifest(null, "9.9.9", hash), /no architecture\.64bit/);
  assert.throws(
    () => updateScoopManifest({ architecture: {} }, "9.9.9", hash),
    /no architecture\.64bit/,
  );
});
