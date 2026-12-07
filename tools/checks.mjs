// Checks the gate owns because no external tool performs them.
//
// Each check returns the problems it found, one line per problem. An empty array means the check
// passed. Nothing here writes to the repository except `fixEol`, which is the one repair the gate
// can make without a judgement call, and nothing here needs the network.

import { spawnSync } from "node:child_process";
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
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

const WINDOWS_TARGET = "x86_64-pc-windows-msvc";

// ---------------------------------------------------------------------------
// Line endings
// ---------------------------------------------------------------------------

/** Git's line-ending records for every file the gate can see: tracked and untracked, not ignored. */
export function eolRecords(root) {
  const result = spawnSync(
    "git",
    ["-C", root, "ls-files", "--eol", "-z", "--cached", "--others", "--exclude-standard"],
    { encoding: "utf8" },
  );
  if (result.error) {
    throw new Error(`could not run git: ${result.error.message}`);
  }
  if (result.status !== 0) {
    throw new Error(`git ls-files --eol failed: ${(result.stderr ?? "").trim()}`);
  }
  return result.stdout.split("\0").filter(Boolean);
}

function workingTreeEnding(meta) {
  const match = /\bw\/(\S+)/.exec(meta);
  return match === null ? null : match[1];
}

/** Every text file Git sees with CRLF or mixed endings in the working tree. */
export function eolProblems(records) {
  const problems = [];

  for (const record of records) {
    const tab = record.indexOf("\t");
    if (tab === -1) {
      continue;
    }
    const file = record.slice(tab + 1);
    if (file.endsWith(".bat") || file.endsWith(".cmd")) {
      continue;
    }
    const working = workingTreeEnding(record.slice(0, tab));
    if (working === "crlf" || working === "mixed") {
      problems.push(
        `${file}: working tree line endings are ${working.toUpperCase()}; the repository uses LF`,
      );
    }
  }

  return problems;
}

export function checkEol(root) {
  try {
    return eolProblems(eolRecords(root));
  } catch (error) {
    return [error.message];
  }
}

/** Rewrites CRLF and mixed endings to LF, then returns whatever still fails. */
export function fixEol(root) {
  let records;
  try {
    records = eolRecords(root);
  } catch (error) {
    return [error.message];
  }

  for (const record of records) {
    const tab = record.indexOf("\t");
    if (tab === -1) {
      continue;
    }
    const file = record.slice(tab + 1);
    if (file.endsWith(".bat") || file.endsWith(".cmd")) {
      continue;
    }
    const working = workingTreeEnding(record.slice(0, tab));
    if (working !== "crlf" && working !== "mixed") {
      continue;
    }
    const target = path.join(root, file);
    const content = readFileSync(target, "utf8");
    writeFileSync(target, content.replace(/\r\n/g, "\n").replace(/\r/g, "\n"));
  }

  return checkEol(root);
}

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
    `brew tap ${TAP_OWNER}/${TAP_SHORT}`,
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
// The update script
// ---------------------------------------------------------------------------

const WINDOWS_BASH = [
  "C:\\Program Files\\Git\\bin\\bash.exe",
  "C:\\Program Files (x86)\\Git\\bin\\bash.exe",
];

/** The bash that can run the update script, or null when there is none on this machine. */
export function resolveBash() {
  const candidates = [];
  if (process.env.GATE_BASH) {
    candidates.push(process.env.GATE_BASH);
  }
  if (process.platform === "win32") {
    // Prefer Git Bash over a `bash` on PATH that may be WSL, which cannot read a Windows path.
    candidates.push(...WINDOWS_BASH, "bash");
  } else {
    candidates.push("bash");
  }

  for (const candidate of candidates) {
    const probe = spawnSync(candidate, ["--version"], { stdio: "ignore" });
    if (!probe.error && probe.status === 0) {
      return candidate;
    }
  }

  return null;
}

function runScript(bash, directory, arguments_) {
  return spawnSync(bash, [path.join(directory, "scripts", "update-monospace.sh"), ...arguments_], {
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
 * Runs the update script against a copy of the current tree, with the checksums the manifests
 * already carry, and requires every byte to come back unchanged.
 *
 * This is the one check that exercises the real script instead of reading it. It is offline and
 * side-effect free: the repository is copied into a temporary directory and the two manifests are
 * compared to the originals, so a failure names the file the script would have rewritten.
 */
export function idempotencyProblems(root) {
  const bash = resolveBash();
  if (bash === null) {
    return ["`bash` was not found on PATH; the update script cannot be exercised"];
  }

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
    return [`${FORMULA_PATH}: the version cannot drive the script`];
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
    sums.set(WINDOWS_TARGET, windowsHash);
  }
  for (const entry of TARGETS) {
    if (!sums.has(entry.target)) {
      return [`${FORMULA_PATH}: no checksum for ${entry.target}`];
    }
  }

  const scratch = mkdtempSync(path.join(os.tmpdir(), "monospace-tap-gate-"));
  try {
    for (const directory of ["scripts", "Formula", "bucket"]) {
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

    const first = runScript(bash, scratch, [formula.version, "sums"]);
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

    const second = runScript(bash, scratch, [formula.version, "sums"]);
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
