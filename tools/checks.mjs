// Checks the gate owns because no external tool performs them.
//
// Each check returns the problems it found, one line per problem. An empty array means the check
// passed. Nothing here writes to the repository, and nothing here needs the network.

import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

import {
  assetName,
  BUCKET_PATH,
  FORMULA_PATH,
  HOMEPAGE,
  parseFormula,
  PROJECT_URL,
  SCRIPT_PATH,
  TARGETS,
  TAP_OWNER,
  TAP_REPOSITORY,
  TAP_SHORT,
  targetOfAssetUrl,
} from "./manifests.mjs";

// ---------------------------------------------------------------------------
// README
// ---------------------------------------------------------------------------

function localLinkProblems(root, file, text) {
  const problems = [];

  for (const match of text.matchAll(/\[[^\]]*\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g)) {
    const target = match[1];
    if (/^(https?:|mailto:|#)/.test(target)) {
      continue;
    }
    const [withoutFragment] = target.split("#");
    if (!withoutFragment) {
      continue;
    }
    const resolved = path.resolve(root, path.dirname(file), withoutFragment);
    if (!existsSync(resolved)) {
      problems.push(`${file}: link target ${target} does not exist`);
    }
  }

  return problems;
}

/**
 * The install commands have to name the tap this repository actually publishes, and every local
 * link has to resolve. The commands are the product here; a typo in one costs a user a failed
 * install, which CI cannot reproduce from the manifest alone.
 */
export function readmeProblems(root) {
  const problems = [];
  const readmePath = path.join(root, "README.md");
  let readme;

  try {
    readme = readFileSync(readmePath, "utf8");
  } catch (error) {
    return [`README.md: could not be read: ${error.message}`];
  }

  const required = [
    `brew install ${TAP_OWNER}/${TAP_SHORT}/monospace`,
    `scoop bucket add ${TAP_OWNER} https://github.com/${TAP_REPOSITORY}`,
    `scoop install ${TAP_OWNER}/monospace`,
    PROJECT_URL,
    HOMEPAGE,
  ];

  for (const command of required) {
    if (!readme.includes(command)) {
      problems.push(`README.md: missing \`${command}\``);
    }
  }

  problems.push(...localLinkProblems(root, "README.md", readme));

  const setupPath = path.join(root, "SETUP.md");
  if (existsSync(setupPath)) {
    problems.push(...localLinkProblems(root, "SETUP.md", readFileSync(setupPath, "utf8")));
  }

  return problems;
}

// ---------------------------------------------------------------------------
// The updater
// ---------------------------------------------------------------------------

function runScript(directory, arguments_) {
  return spawnSync(process.execPath, [path.join(directory, SCRIPT_PATH), ...arguments_], {
    cwd: directory,
    encoding: "utf8",
  });
}

function scriptFailure(result) {
  const detail = [result.stdout, result.stderr].filter(Boolean).join("\n").trim();
  const oneLine = detail === "" ? "" : `:\n${detail}`;
  return `the update script exited with status ${result.status}${oneLine}`;
}

function firstDifference(expected, actual) {
  const left = expected.split("\n");
  const right = actual.split("\n");
  for (let index = 0; index < Math.max(left.length, right.length); index += 1) {
    if (left[index] !== right[index]) {
      return `first difference at line ${index + 1}`;
    }
  }
  return "content differs";
}

function outputs(directory) {
  return {
    [FORMULA_PATH]: readFileSync(path.join(directory, FORMULA_PATH), "utf8"),
    [BUCKET_PATH]: readFileSync(path.join(directory, BUCKET_PATH), "utf8"),
  };
}

/**
 * Runs the updater against a copy of the current tree, with the checksums the manifests already
 * carry, and requires every byte to come back unchanged.
 *
 * This is the one check that exercises the real updater instead of reading it. It is offline and
 * side-effect free: the repository is copied into a temporary directory and the two manifests are
 * compared to the originals, so a failure names the file the updater would have rewritten. Node
 * runs the script, so the check needs nothing beyond the interpreter already running the gate.
 */
export function idempotencyProblems(root) {
  let formulaText;
  let bucket;
  try {
    formulaText = readFileSync(path.join(root, FORMULA_PATH), "utf8");
    bucket = JSON.parse(readFileSync(path.join(root, BUCKET_PATH), "utf8"));
  } catch (error) {
    return [`could not read the manifests: ${error.message}`];
  }

  const formula = parseFormula(formulaText);
  if (typeof formula.version !== "string" || !/^\d+\.\d+\.\d+$/.test(formula.version)) {
    return [`${FORMULA_PATH}: the version cannot drive the updater`];
  }

  const sums = new Map();
  for (const asset of formula.assets) {
    const target = targetOfAssetUrl(asset.url, formula.version);
    if (target !== null && asset.sha256 !== null) {
      sums.set(target, asset.sha256);
    }
  }
  const windowsHash = bucket?.architecture?.["64bit"]?.hash;
  if (typeof windowsHash === "string") {
    sums.set("x86_64-pc-windows-msvc", windowsHash);
  }
  for (const entry of TARGETS) {
    if (!sums.has(entry.target)) {
      return [`${FORMULA_PATH}: no checksum for ${entry.target}`];
    }
  }

  const scratch = mkdtempSync(path.join(os.tmpdir(), "monospace-tap-gate-"));
  try {
    for (const directory of ["tools", "Formula", "bucket"]) {
      cpSync(path.join(root, directory), path.join(scratch, directory), { recursive: true });
    }

    const sumsDirectory = path.join(scratch, "sums");
    mkdirSync(sumsDirectory);
    for (const entry of TARGETS) {
      const name = assetName(formula.version, entry.target);
      writeFileSync(
        path.join(sumsDirectory, `${name}.sha256`),
        `${sums.get(entry.target)}  ${name}\n`,
      );
    }

    const first = runScript(scratch, [formula.version, "sums"]);
    if (first.status !== 0) {
      return [scriptFailure(first)];
    }

    const problems = [];
    const expected = outputs(root);
    const afterFirst = outputs(scratch);
    for (const relative of [FORMULA_PATH, BUCKET_PATH]) {
      if (afterFirst[relative] !== expected[relative]) {
        problems.push(
          `${relative}: not a fixed point of the update script (${firstDifference(expected[relative], afterFirst[relative])})`,
        );
      }
    }

    const second = runScript(scratch, [formula.version, "sums"]);
    if (second.status !== 0) {
      return [scriptFailure(second)];
    }
    const afterSecond = outputs(scratch);
    for (const relative of [FORMULA_PATH, BUCKET_PATH]) {
      if (afterSecond[relative] !== afterFirst[relative]) {
        problems.push(`${relative}: not idempotent; a second run changed the file again`);
      }
    }

    return problems;
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}

/** Re-exported so a test can name the script it is exercising without importing two modules. */
export { SCRIPT_PATH };
