// What the manifests check is for: each mutation below is a way the two files can drift apart
// while both still parse, and every one of them has to be reported.

import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";

import { eolProblems, readmeProblems } from "../tools/checks.mjs";
import { manifestProblems } from "../tools/manifests.mjs";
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

test("a script that lost a target is refused", () => {
  const problems = problemsAfter((directory) => {
    const file = path.join(directory, "scripts/update-monospace.sh");
    writeFileSync(file, readFileSync(file, "utf8").replace('  "aarch64-unknown-linux-gnu"\n', ""));
  });

  assert.ok(includes(problems, "targets are"), problems.join("\n"));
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

test("line endings are judged per file and .cmd is exempt", () => {
  assert.deepEqual(eolProblems(["i/lf w/lf attr/\tREADME.md"]), []);
  assert.deepEqual(eolProblems(["i/lf w/crlf attr/text=auto eol=lf\tREADME.md"]), [
    "README.md: working tree line endings are CRLF; the repository uses LF",
  ]);
  assert.deepEqual(eolProblems(["i/lf w/mixed attr/\tscripts/update-monospace.sh"]), [
    "scripts/update-monospace.sh: working tree line endings are MIXED; the repository uses LF",
  ]);
  assert.deepEqual(eolProblems(["i/crlf w/crlf attr/text=auto eol=crlf\ttool.cmd"]), []);
  assert.deepEqual(eolProblems(["i/lf w/none attr/-text\tasset.zip"]), []);
});
