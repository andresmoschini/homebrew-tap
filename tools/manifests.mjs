// What the two manifests describe, and how the updater writes them.
//
// Nothing here parses Ruby or trusts the Scoop manifest's shape. It reads the formula as the
// regular text `renderFormula` writes, and the bucket as JSON, then asks the one question that
// matters: do they describe the same release, asset by asset? `ruby -c` and `brew audit` remain
// the authorities on syntax and Homebrew policy; this module is the authority on agreement.

import { readFileSync } from "node:fs";
import path from "node:path";

/** The project whose releases this repository packages. */
export const PROJECT = "andresmoschini/monospace";
export const PROJECT_URL = `https://github.com/${PROJECT}`;
export const HOMEPAGE = "https://andresmoschini.github.io/monospace/";
export const DESCRIPTION = "Interactive terminal editor for ASCII and Unicode box-drawing diagrams";

/** The tap this repository publishes, as Homebrew names it. */
export const TAP_OWNER = "andresmoschini";
export const TAP_REPOSITORY = `${TAP_OWNER}/homebrew-tap`;
/** `homebrew-tap` is `andresmoschini/tap` to Homebrew, which strips the prefix. */
export const TAP_SHORT = "tap";

export const FORMULA_PATH = "Formula/monospace.rb";
export const BUCKET_PATH = "bucket/monospace.json";
export const SCRIPT_PATH = "tools/update-monospace.mjs";

/** Every archive the release publishes, once. Order is the release workflow's order. */
export const TARGETS = Object.freeze([
  { target: "aarch64-apple-darwin", archive: "tar.gz", platform: "macos", arch: "arm" },
  { target: "x86_64-apple-darwin", archive: "tar.gz", platform: "macos", arch: "intel" },
  { target: "x86_64-unknown-linux-gnu", archive: "tar.gz", platform: "linux", arch: "intel" },
  { target: "aarch64-unknown-linux-gnu", archive: "tar.gz", platform: "linux", arch: "arm" },
  { target: "x86_64-pc-windows-msvc", archive: "zip", platform: "windows", arch: "intel" },
]);

const WINDOWS_TARGET = "x86_64-pc-windows-msvc";
const RELEASE_BASE = `${PROJECT_URL}/releases/download`;

function targetEntry(target) {
  const entry = TARGETS.find((candidate) => candidate.target === target);
  if (entry === undefined) {
    throw new Error(`unknown release target: ${target}`);
  }
  return entry;
}

export function assetName(version, target) {
  return `monospace-v${version}-${target}.${targetEntry(target).archive}`;
}

export function assetUrl(version, target) {
  return `${RELEASE_BASE}/v${version}/${assetName(version, target)}`;
}

export function checksumUrl(version, target) {
  return `${assetUrl(version, target)}.sha256`;
}

export function extractDir(version) {
  return `monospace-v${version}-${WINDOWS_TARGET}`;
}

/** The target an asset URL names, or null when the URL is not one of this release's assets. */
export function targetOfAssetUrl(url, version) {
  const entry = TARGETS.find((candidate) => assetUrl(version, candidate.target) === url);
  return entry === undefined ? null : entry.target;
}

/** The Homebrew block an architecture's asset belongs in. */
function expectedContext(entry) {
  return entry.platform === "macos"
    ? ["on_macos", `on_${entry.arch}`]
    : ["on_linux", `on_${entry.arch}`];
}

function isSha256(value) {
  return typeof value === "string" && /^[0-9a-f]{64}$/.test(value);
}

/**
 * The release a versioned asset URL names, or `null` when it names none.
 *
 * **The formula has no `version` line, and this is where its version comes from.** Homebrew reads a
 * version from the URL and `brew audit --strict` refuses a `version` that repeats what it can scan,
 * so the URL is the one place the release is written and this is the same reading Homebrew does. A
 * manifest whose assets disagreed would install one release under another's name, which is why
 * every URL is read rather than the first.
 */
export function versionOfAssetUrl(url) {
  const match = /\/releases\/download\/v(\d+\.\d+\.\d+)\//.exec(url);
  return match === null ? null : match[1];
}

function isVersion(value) {
  return typeof value === "string" && /^\d+\.\d+\.\d+$/.test(value);
}

/**
 * The whole formula, rendered from a version and the four non-Windows digests.
 *
 * `hashes` is a `Map` keyed by target or a plain object with the same keys. The template is
 * deterministic on purpose: LF endings, two-space indentation and a final newline, so the
 * idempotency check can compare the file byte for byte. The comments and the `test do` block are
 * part of the template because `brew style` and `brew audit --strict` read them too.
 */
export function renderFormula(version, hashes) {
  if (!isVersion(version)) {
    throw new Error(`expected a version like 0.1.5, got '${version}'`);
  }

  const digestOf = (target) => {
    const digest = hashes instanceof Map ? hashes.get(target) : hashes?.[target];
    if (!isSha256(digest)) {
      throw new Error(`expected a lowercase SHA-256 digest for ${target}, got '${digest}'`);
    }
    return digest;
  };

  const macosArm = digestOf("aarch64-apple-darwin");
  const macosIntel = digestOf("x86_64-apple-darwin");
  const linuxArm = digestOf("aarch64-unknown-linux-gnu");
  const linuxIntel = digestOf("x86_64-unknown-linux-gnu");

  return (
    [
      "class Monospace < Formula",
      `  desc "${DESCRIPTION}"`,
      `  homepage "${HOMEPAGE}"`,
      "  # No `version`: Homebrew reads it from the url, and `brew audit --strict` refuses a version line",
      "  # that repeats what it can scan. The release tag is the one place the version is written.",
      '  license "MIT"',
      "",
      "  on_macos do",
      "    on_arm do",
      `      url "${assetUrl(version, "aarch64-apple-darwin")}"`,
      `      sha256 "${macosArm}"`,
      "    end",
      "",
      "    on_intel do",
      `      url "${assetUrl(version, "x86_64-apple-darwin")}"`,
      `      sha256 "${macosIntel}"`,
      "    end",
      "  end",
      "",
      "  on_linux do",
      "    on_arm do",
      `      url "${assetUrl(version, "aarch64-unknown-linux-gnu")}"`,
      `      sha256 "${linuxArm}"`,
      "    end",
      "",
      "    on_intel do",
      `      url "${assetUrl(version, "x86_64-unknown-linux-gnu")}"`,
      `      sha256 "${linuxIntel}"`,
      "    end",
      "  end",
      "",
      "  # The archive holds a single `monospace-v<version>-<target>/` directory, which Homebrew unwraps,",
      "  # so the binary sits at the archive root by the time this runs.",
      "  def install",
      '    bin.install "monospace"',
      "  end",
      "",
      "  test do",
      "    # The binary takes `usage: monospace [path]` and has no `--version` flag: its version is only",
      "    # drawn in the running interface. An extra argument is rejected before the terminal is taken,",
      "    # which makes this a non-interactive check of the argument parsing and the usage text.",
      '    assert_match "usage: monospace [path]",',
      '                 shell_output("#{bin}/monospace first-argument second-argument 2>&1", 1)',
      "  end",
      "end",
    ].join("\n") + "\n"
  );
}

/**
 * A copy of the Scoop manifest with the four release-dependent values replaced.
 *
 * It is pure: the argument is not mutated, and the returned object keeps the original key order so
 * a rewrite stays a value change rather than a reformat. `autoupdate` stays untouched with its
 * `$version` templates, because Scoop runs it on a release it finds by itself.
 */
export function updateScoopManifest(currentManifest, version, windowsHash) {
  if (!isVersion(version)) {
    throw new Error(`expected a version like 0.1.5, got '${version}'`);
  }
  if (!isSha256(windowsHash)) {
    throw new Error(`expected a lowercase SHA-256 digest, got '${windowsHash}'`);
  }

  const architecture = currentManifest?.architecture;
  const windows = architecture?.["64bit"];
  if (
    currentManifest === null ||
    typeof currentManifest !== "object" ||
    Array.isArray(currentManifest) ||
    architecture === null ||
    typeof architecture !== "object" ||
    Array.isArray(architecture) ||
    windows === null ||
    typeof windows !== "object" ||
    Array.isArray(windows)
  ) {
    throw new Error("the current manifest has no architecture.64bit object");
  }

  return {
    ...currentManifest,
    version,
    architecture: {
      ...architecture,
      "64bit": {
        ...windows,
        url: assetUrl(version, WINDOWS_TARGET),
        hash: windowsHash,
        extract_dir: extractDir(version),
      },
    },
  };
}

/**
 * Reads the formula as text, keeping the `on_macos`/`on_linux` block each asset sits in.
 *
 * The stack is exact for the shape the update script writes. A formula that grows an `if` around
 * an asset would make it wrong, which is why the expected context is checked rather than assumed:
 * the failure is loud and the reader knows to teach this parser the new shape.
 */
export function parseFormula(text) {
  const formula = {
    version: null,
    desc: null,
    homepage: null,
    license: null,
    assets: [],
    hasTest: false,
    testUsage: false,
    problems: [],
  };

  const stack = [];
  let current = null;

  for (const [index, raw] of text.split(/\r?\n/).entries()) {
    const line = raw.trimEnd();
    const lineNumber = index + 1;
    let match;

    if ((match = /^\s*(on_macos|on_linux)\s+do\s*$/.exec(line))) {
      stack.push(match[1]);
    } else if ((match = /^\s*(on_arm|on_intel)\s+do\s*$/.exec(line))) {
      stack.push(match[1]);
    }

    if ((match = /^\s*version\s+"([^"]*)"/.exec(line))) {
      formula.problems.push(
        `line ${lineNumber}: a version line, which Homebrew reads from the url and ` +
          `\`brew audit --strict\` refuses as a repetition`,
      );
    } else if ((match = /^\s*desc\s+"([^"]*)"/.exec(line))) {
      formula.desc = match[1];
    } else if ((match = /^\s*homepage\s+"([^"]*)"/.exec(line))) {
      formula.homepage = match[1];
    } else if ((match = /^\s*license\s+"([^"]*)"/.exec(line))) {
      formula.license = match[1];
    } else if ((match = /^\s*url\s+"([^"]*)"/.exec(line))) {
      current = { url: match[1], sha256: null, context: [...stack], line: lineNumber };
      formula.assets.push(current);
      const named = versionOfAssetUrl(match[1]);
      if (named !== null) {
        if (formula.version === null) {
          formula.version = named;
        } else if (formula.version !== named) {
          formula.problems.push(
            `line ${lineNumber}: ${match[1]} is an asset of v${named}, and the formula's other ` +
              `assets are v${formula.version}`,
          );
        }
      }
    } else if ((match = /^\s*sha256\s+"([^"]*)"/.exec(line))) {
      if (current === null || current.sha256 !== null) {
        formula.problems.push(`line ${lineNumber}: a sha256 that does not follow a url`);
      } else {
        current.sha256 = match[1];
      }
    }

    if (/^\s*test\s+do\s*$/.test(line)) {
      formula.hasTest = true;
    }
    if (/assert_match\s+"usage: monospace \[path\]"/.test(line)) {
      formula.testUsage = true;
    }
    if (/^\s*end\s*$/.test(line) && stack.length > 0) {
      stack.pop();
    }
  }

  return formula;
}

function read(root, relative, problems) {
  try {
    return readFileSync(path.join(root, relative), "utf8");
  } catch (error) {
    problems.push(`${relative}: could not be read: ${error.message}`);
    return null;
  }
}

function checkFormula(formula, problems) {
  const versionIsValid = isVersion(formula.version);
  if (formula.version === null) {
    problems.push(`${FORMULA_PATH}: no url names a release, so there is no version to read`);
  } else if (!versionIsValid) {
    problems.push(`${FORMULA_PATH}: the url names a version that is not three parts like 0.1.4`);
  }
  if (formula.desc !== DESCRIPTION) {
    problems.push(`${FORMULA_PATH}: desc must be ${DESCRIPTION}`);
  }
  if (formula.homepage !== HOMEPAGE) {
    problems.push(`${FORMULA_PATH}: homepage must be ${HOMEPAGE}`);
  }
  if (formula.license !== "MIT") {
    problems.push(`${FORMULA_PATH}: license must be MIT, the license in LICENSE`);
  }
  if (!formula.hasTest) {
    problems.push(`${FORMULA_PATH}: no test do block; brew test would have nothing to run`);
  }
  if (!formula.testUsage) {
    problems.push(
      `${FORMULA_PATH}: test does not assert the usage line, so it could pass on a broken binary`,
    );
  }

  const expected = TARGETS.filter((entry) => entry.platform !== "windows");
  const seen = new Map();
  const sums = new Map();

  if (!versionIsValid) {
    return sums;
  }

  for (const asset of formula.assets) {
    const target = targetOfAssetUrl(asset.url, formula.version);
    if (target === null) {
      problems.push(
        `${FORMULA_PATH} line ${asset.line}: ${asset.url} is not an asset of v${formula.version}`,
      );
      continue;
    }
    if (target === WINDOWS_TARGET) {
      problems.push(
        `${FORMULA_PATH} line ${asset.line}: the Windows archive belongs in the Scoop bucket`,
      );
      continue;
    }

    const entry = targetEntry(target);
    const context = expectedContext(entry);
    if (JSON.stringify(asset.context) !== JSON.stringify(context)) {
      problems.push(
        `${FORMULA_PATH} line ${asset.line}: ${target} sits in ${asset.context.join(" > ") || "no block"}, not ${context.join(" > ")}`,
      );
    }

    if (seen.has(target)) {
      problems.push(`${FORMULA_PATH} line ${asset.line}: a second asset for ${target}`);
    }
    seen.set(target, asset);

    if (asset.sha256 === null) {
      problems.push(`${FORMULA_PATH} line ${asset.line}: ${target} has no sha256`);
    } else if (!isSha256(asset.sha256)) {
      problems.push(
        `${FORMULA_PATH} line ${asset.line}: ${target}'s sha256 is not 64 lowercase hex`,
      );
    } else if (sums.has(asset.sha256)) {
      problems.push(
        `${FORMULA_PATH} line ${asset.line}: ${target} and ${sums.get(asset.sha256)} share a sha256`,
      );
    } else {
      sums.set(asset.sha256, target);
    }
  }

  for (const entry of expected) {
    if (!seen.has(entry.target)) {
      problems.push(`${FORMULA_PATH}: no asset for ${entry.target}`);
    }
  }

  return sums;
}

function substituteVersion(template, version) {
  return typeof template === "string" ? template.replaceAll("$version", version) : template;
}

function checkBucket(bucket, formulaVersion, problems, formulaSums) {
  if (bucket === null || typeof bucket !== "object" || Array.isArray(bucket)) {
    problems.push(`${BUCKET_PATH}: the manifest is not a JSON object`);
    return;
  }

  const versionIsValid = isVersion(bucket.version);
  if (!versionIsValid) {
    problems.push(`${BUCKET_PATH}: version is not a three-part version like 0.1.4`);
  } else if (formulaVersion !== null && bucket.version !== formulaVersion) {
    problems.push(
      `${BUCKET_PATH}: version ${bucket.version} disagrees with the formula's ${formulaVersion}`,
    );
  }
  if (bucket.description !== DESCRIPTION) {
    problems.push(`${BUCKET_PATH}: description disagrees with the formula`);
  }
  if (bucket.homepage !== HOMEPAGE) {
    problems.push(`${BUCKET_PATH}: homepage must be ${HOMEPAGE}`);
  }
  if (bucket.license !== "MIT") {
    problems.push(`${BUCKET_PATH}: license must be MIT`);
  }

  const architecture = bucket.architecture;
  if (architecture === null || typeof architecture !== "object" || Array.isArray(architecture)) {
    problems.push(`${BUCKET_PATH}: no architecture object`);
    return;
  }
  const keys = Object.keys(architecture);
  if (JSON.stringify(keys) !== JSON.stringify(["64bit"])) {
    problems.push(
      `${BUCKET_PATH}: architecture must have exactly 64bit, not ${keys.join(", ") || "nothing"}`,
    );
  }

  const windows = architecture["64bit"];
  if (windows === null || typeof windows !== "object") {
    problems.push(`${BUCKET_PATH}: architecture.64bit is missing`);
    return;
  }

  if (!isSha256(windows.hash)) {
    problems.push(`${BUCKET_PATH}: hash is not 64 lowercase hex`);
  } else if (formulaSums.has(windows.hash)) {
    problems.push(
      `${BUCKET_PATH}: the Windows hash is the same as ${formulaSums.get(windows.hash)}'s`,
    );
  }
  if (bucket.bin !== "monospace.exe") {
    problems.push(`${BUCKET_PATH}: bin must be monospace.exe`);
  }

  // `checkver` names the repository and nothing else: with a `github` key and no `regex`, Scoop
  // reads the release's tag and applies its own default, which is what makes a prerelease tag stay
  // a prerelease. A hand-written pattern is a second rule for the same question, and the one that
  // used to sit here (`v([\d.]+)`) also matched inside a longer tag.
  const checkver = bucket.checkver;
  if (checkver === null || typeof checkver !== "object" || Array.isArray(checkver)) {
    problems.push(`${BUCKET_PATH}: no checkver object`);
  } else {
    if (checkver.github !== PROJECT_URL) {
      problems.push(`${BUCKET_PATH}: checkver.github must be ${PROJECT_URL}`);
    }
    if ("regex" in checkver) {
      problems.push(
        `${BUCKET_PATH}: checkver carries a regex; the GitHub default already reads the release tag`,
      );
    }
  }

  const autoupdate = bucket.autoupdate;
  if (autoupdate === null || typeof autoupdate !== "object") {
    problems.push(`${BUCKET_PATH}: no autoupdate`);
    return;
  }

  if (versionIsValid) {
    const expectedUrl = assetUrl(bucket.version, WINDOWS_TARGET);
    if (windows.url !== expectedUrl) {
      problems.push(`${BUCKET_PATH}: url is not the Windows asset of v${bucket.version}`);
    }
    if (windows.extract_dir !== extractDir(bucket.version)) {
      problems.push(`${BUCKET_PATH}: extract_dir must be ${extractDir(bucket.version)}`);
    }
  }

  const update = autoupdate.architecture?.["64bit"];
  if (update === null || typeof update !== "object") {
    problems.push(`${BUCKET_PATH}: autoupdate.architecture.64bit is missing`);
  } else if (versionIsValid) {
    const expectedUrl = assetUrl(bucket.version, WINDOWS_TARGET);

    if (!String(update.url).includes("$version")) {
      problems.push(`${BUCKET_PATH}: autoupdate url does not use $version`);
    } else if (substituteVersion(update.url, bucket.version) !== expectedUrl) {
      problems.push(`${BUCKET_PATH}: autoupdate url does not describe the Windows asset`);
    }

    const hash = update.hash;
    if (hash === null || typeof hash !== "object" || typeof hash.url !== "string") {
      problems.push(`${BUCKET_PATH}: autoupdate hash is not { url: ... }`);
    } else if (!hash.url.includes("$version")) {
      problems.push(`${BUCKET_PATH}: autoupdate hash url does not use $version`);
    } else if (
      substituteVersion(hash.url, bucket.version) !== checksumUrl(bucket.version, WINDOWS_TARGET)
    ) {
      problems.push(`${BUCKET_PATH}: autoupdate hash does not point at the published .sha256`);
    }
  }

  // The directory an archive unpacks into belongs beside the URL that names that archive; at the
  // autoupdate's root it would describe the manifest as a whole, which has no single archive.
  if ("extract_dir" in autoupdate) {
    problems.push(
      `${BUCKET_PATH}: autoupdate.extract_dir belongs inside autoupdate.architecture.64bit, beside its url`,
    );
  } else if (versionIsValid && update !== null && typeof update === "object") {
    if (!String(update.extract_dir).includes("$version")) {
      problems.push(
        `${BUCKET_PATH}: autoupdate.architecture.64bit extract_dir does not use $version`,
      );
    } else if (
      substituteVersion(update.extract_dir, bucket.version) !== extractDir(bucket.version)
    ) {
      problems.push(
        `${BUCKET_PATH}: autoupdate.architecture.64bit extract_dir does not follow the version`,
      );
    }
  }
}

/**
 * Every way the formula and the bucket disagree about the release.
 *
 * `root` is a directory holding Formula/ and bucket/, so a test can point this at a mutated copy
 * instead of the repository. The updater imports the same helpers this module exports, so there is
 * no second copy of the targets or the repository to fall out of step.
 */
export function manifestProblems(root) {
  const problems = [];
  const formulaText = read(root, FORMULA_PATH, problems);
  const bucketText = read(root, BUCKET_PATH, problems);

  if (formulaText === null || bucketText === null) {
    return problems;
  }

  if (/REPLACE_WITH_SHA256/.test(formulaText) || /REPLACE_WITH_SHA256/.test(bucketText)) {
    problems.push("a REPLACE_WITH_SHA256 placeholder is still in place");
  }

  const formula = parseFormula(formulaText);
  problems.push(...formula.problems.map((problem) => `${FORMULA_PATH}: ${problem}`));
  const sums = checkFormula(formula, problems);

  let bucket = null;
  try {
    bucket = JSON.parse(bucketText);
  } catch (error) {
    problems.push(`${BUCKET_PATH}: not JSON: ${error.message}`);
    return problems;
  }

  checkBucket(bucket, formula.version, problems, sums);

  return problems;
}
