#!/usr/bin/env node
//
// Repository automation for the monospace tap.
//
// This is the single entry point for the quality gate. `.githooks/pre-commit` and
// `.github/workflows/ci.yml` invoke `node tools/gate.mjs check`, and nothing else, so there is
// exactly one definition of what "green" means and no way for the two to drift apart.
//
// Design notes
//
// **No dependencies of its own.** Every step is Node's standard library or a program the host
// already provides: `ruby` reads the formula and `node --test` runs the tests. There is no npm
// toolchain to install, so `setup` only points Git at the hooks.
//
// **Every step runs even after one fails.** A gate that stops at the first problem turns one broken
// commit into several round trips, and the steps are cheap enough that finishing is free.
//
// **Offline by default.** Reading the release page is a separate flag because a network answer is
// not a property of the tree: `--online` adds one step, and CI runs it in its own job.
//
// **The repository root comes from this file, not from the current directory.** A step therefore
// reads the same paths whether the gate was started at the root, from a subdirectory, or by the
// release workflow of the main project from a different checkout.

import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import { idempotencyProblems, readmeProblems } from "./checks.mjs";
import { assetUrl, checksumUrl, manifestProblems, parseFormula, TARGETS } from "./manifests.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

const INSTALL_HINTS = {
  ruby: "scoop install ruby, brew install ruby, or apt-get install ruby",
};

// ---------------------------------------------------------------------------
// Running things
// ---------------------------------------------------------------------------

function hasCommand(name) {
  const probe = spawnSync(name, ["--version"], { stdio: "ignore" });
  return !probe.error && probe.status === 0;
}

function runExternal(program, arguments_) {
  const result = spawnSync(program, arguments_, { cwd: ROOT, stdio: "inherit" });
  if (result.error) {
    return [`could not run \`${program}\`: ${result.error.message}`];
  }
  if (result.status !== 0) {
    return [`\`${program} ${arguments_.join(" ")}\` exited with status ${result.status}`];
  }
  return [];
}

function runTests() {
  const result = spawnSync(process.execPath, ["--test", "tests"], { cwd: ROOT, stdio: "inherit" });
  if (result.error) {
    return [`could not run the tests: ${result.error.message}`];
  }
  return result.status === 0 ? [] : [`the tests exited with status ${result.status}`];
}

// ---------------------------------------------------------------------------
// Preconditions
// ---------------------------------------------------------------------------

function nodeVersionProblems() {
  let pinned;
  try {
    pinned = readFileSync(path.join(ROOT, ".nvmrc"), "utf8").trim().replace(/^v/, "");
  } catch (error) {
    return [`.nvmrc could not be read: ${error.message}`];
  }

  const expected = pinned.split(".")[0];
  const actual = process.versions.node.split(".")[0];
  if (expected !== actual) {
    return [`Node ${expected} is required by .nvmrc; this is ${process.versions.node}`];
  }
  return [];
}

function preconditions(selected) {
  const problems = [...nodeVersionProblems()];
  const needs = new Set(selected.flatMap((step) => step.needs));

  for (const tool of ["ruby"]) {
    if (needs.has(tool) && !hasCommand(tool)) {
      problems.push(`\`${tool}\` was not found on PATH (${INSTALL_HINTS[tool]})`);
    }
  }

  return problems;
}

// ---------------------------------------------------------------------------
// Steps
// ---------------------------------------------------------------------------

function spawnStep(name, program, arguments_, needs = []) {
  return {
    name,
    needs,
    run: () => runExternal(program, arguments_),
  };
}

/**
 * Every step of the quality gate, in the order they run.
 *
 * A step passes or fails on its exit code alone. That is the same deliberate limit as the main
 * repository: a tool that prints a warning and exits zero passes here. Watch the output rather
 * than trusting a green run.
 */
export const GATE = [
  spawnStep("ruby", "ruby", ["-c", "Formula/monospace.rb"], ["ruby"]),
  {
    name: "manifests",
    needs: [],
    run: () => manifestProblems(ROOT),
  },
  {
    name: "readme",
    needs: [],
    run: () => readmeProblems(ROOT),
  },
  {
    name: "idempotent",
    needs: [],
    run: () => idempotencyProblems(ROOT),
  },
  {
    name: "tests",
    needs: [],
    run: runTests,
  },
];

/**
 * Network checks. They are not part of `GATE`: the published release is a fact about GitHub, not
 * about the tree, and an outage must not turn a correct commit red. `check --online` adds this.
 */
const ONLINE_STEP = {
  name: "online",
  needs: [],
  run: () => onlineProblems(),
};

/** Selects steps from `all`, in `all` order, rejecting names it does not know. */
export function selectSteps(all, names) {
  if (names.length === 0) {
    return [...all];
  }

  for (const name of names) {
    if (!all.some((step) => step.name === name)) {
      throw new Error(
        `\`${name}\` is not a step of the gate.\nThe steps are: ${all.map((step) => step.name).join(", ")}.`,
      );
    }
  }

  return all.filter((step) => names.includes(step.name));
}

/**
 * The steps a `check` invocation runs.
 *
 * `online` is a flag, not a step name, so `--online manifests` means the manifests step plus the
 * online one: a caller does not have to remember to name both. Without the flag, the online step is
 * never selected, even though `selectSteps` knows its name for the error message.
 */
export function selectRun(names, online) {
  const all = online ? [...GATE, ONLINE_STEP] : GATE;
  const named = selectSteps(GATE, names);
  return all.filter((step) => named.includes(step) || (online && step === ONLINE_STEP));
}

// ---------------------------------------------------------------------------
// The published release
// ---------------------------------------------------------------------------

/**
 * A fetch that cannot hang a release job. Node has no default request timeout, so a connection that
 * stalls would hold the runner until its own limit with no useful message.
 */
function fetchWithTimeout(url, options = {}) {
  return fetch(url, { ...options, signal: AbortSignal.timeout(30_000) });
}

async function onlineProblems() {
  let version;
  let sums;

  try {
    const formula = parseFormula(readFileSync(path.join(ROOT, "Formula/monospace.rb"), "utf8"));
    const bucket = JSON.parse(readFileSync(path.join(ROOT, "bucket/monospace.json"), "utf8"));
    version = formula.version;
    sums = new Map(
      formula.assets
        .map((asset) => [asset.url, asset.sha256])
        .filter(([, sha]) => typeof sha === "string"),
    );
    sums.set(assetUrl(version, "x86_64-pc-windows-msvc"), bucket.architecture["64bit"].hash);
  } catch (error) {
    return [`could not read the manifests: ${error.message}`];
  }

  if (typeof version !== "string" || !/^\d+\.\d+\.\d+$/.test(version)) {
    return ["the formula has no version to check against the release"];
  }

  const problems = [];

  for (const entry of TARGETS) {
    const url = checksumUrl(version, entry.target);
    try {
      const response = await fetchWithTimeout(url);
      if (!response.ok) {
        problems.push(`${url}: HTTP ${response.status}`);
        continue;
      }
      const digest = (await response.text()).trim().split(/\s+/)[0]?.toLowerCase();
      if (typeof digest !== "string" || !/^[0-9a-f]{64}$/.test(digest)) {
        problems.push(`${url}: no SHA-256 digest in the response`);
        continue;
      }
      const expected = sums.get(assetUrl(version, entry.target));
      if (typeof expected !== "string") {
        problems.push(`${entry.target}: no checksum in the manifests to compare`);
      } else if (digest !== expected) {
        problems.push(`${url}: published ${digest}, the manifests carry ${expected}`);
      }
    } catch (error) {
      problems.push(`${url}: could not be fetched: ${error.message}`);
    }
  }

  for (const entry of TARGETS) {
    const url = assetUrl(version, entry.target);
    try {
      const response = await fetchWithTimeout(url, { method: "HEAD" });
      if (!response.ok) {
        problems.push(`${url}: HTTP ${response.status}`);
      }
    } catch (error) {
      problems.push(`${url}: could not be fetched: ${error.message}`);
    }
  }

  return problems;
}

// ---------------------------------------------------------------------------
// Commands
// ---------------------------------------------------------------------------

function gateStepNames(steps) {
  return steps.map((step) => step.name).join(", ");
}

function summary(selected, all, failed) {
  const partial = selected.length < all.length;

  if (failed.length === 0) {
    if (!partial) {
      return { ok: true, text: `all ${selected.length} checks passed` };
    }
    const notRun = all
      .filter((step) => !selected.some((chosen) => chosen.name === step.name))
      .map((step) => step.name);
    return {
      ok: true,
      text:
        `${selected.length} of ${all.length} checks passed; ${notRun.length} not run: ` +
        `${notRun.join(", ")}\nThis was not the gate. Run \`node tools/gate.mjs check\` ` +
        "with no arguments before committing.",
    };
  }

  if (partial) {
    return {
      ok: false,
      text: `${failed.length} of ${selected.length} selected checks failed: ${failed.join(", ")}`,
    };
  }
  return {
    ok: false,
    text: `${failed.length} of ${selected.length} checks failed: ${failed.join(", ")}`,
  };
}

async function runCheck(arguments_) {
  let online = false;
  const names = [];

  for (const argument of arguments_) {
    if (argument === "--online") {
      online = true;
    } else if (argument.startsWith("-")) {
      console.error(`gate: unknown option \`${argument}\``);
      printUsage();
      return 1;
    } else {
      names.push(argument);
    }
  }

  const all = online ? [...GATE, ONLINE_STEP] : GATE;

  let selected;
  try {
    selected = selectRun(names, online);
  } catch (error) {
    console.error(`gate: ${error.message}`);
    return 1;
  }

  const problems = preconditions(selected);
  if (problems.length > 0) {
    console.error("The gate refuses to start:");
    for (const problem of problems) {
      console.error(`  - ${problem}`);
    }
    console.error("\nNothing was checked. Install what is listed above and try again.");
    return 1;
  }

  if (selected.length < all.length) {
    console.log(`running ${selected.length} of ${all.length} steps: ${gateStepNames(selected)}`);
  }

  const failed = [];
  for (const step of selected) {
    console.log(`\n--- ${step.name} ---`);
    const stepProblems = await step.run();
    if (stepProblems.length > 0) {
      failed.push(step.name);
      console.error(stepProblems.join("\n"));
    }
  }

  const report = summary(selected, all, failed);
  if (report.ok) {
    console.log(`\n${report.text}`);
    return 0;
  }
  console.error(`\n${report.text}`);
  return 1;
}

function runSetup() {
  const problems = nodeVersionProblems();
  if (problems.length > 0) {
    console.error(problems.join("\n"));
    return 1;
  }

  console.log("\n--- setup: git hooks ---");
  const hooks = spawnSync("git", ["config", "--local", "core.hooksPath", ".githooks"], {
    cwd: ROOT,
    stdio: "inherit",
  });
  if (hooks.error) {
    console.error(`could not run git: ${hooks.error.message}`);
    return 1;
  }
  if (hooks.status !== 0) {
    console.error("\n`git config core.hooksPath` failed. Is this directory a Git checkout?");
    return hooks.status ?? 1;
  }
  console.log("Git hooks installed: core.hooksPath=.githooks");
  return 0;
}

function printUsage() {
  console.log(
    "Repository automation for the monospace tap.\n" +
      "\n" +
      "Usage: node tools/gate.mjs <command>\n" +
      "\n" +
      "Commands:\n" +
      `  check [--online] [step...]  Run the quality gate, or only the named steps\n` +
      `                              steps: ${gateStepNames(GATE)}\n` +
      "                              --online also checks the published release\n" +
      "  setup                       Point Git at .githooks after checking .nvmrc\n" +
      "  help                        Show this message",
  );
}

export async function main(argv) {
  const [command, ...rest] = argv;

  switch (command) {
    case "check":
      return runCheck(rest);
    case "setup":
      return runSetup();
    case undefined:
    case "help":
    case "--help":
    case "-h":
      printUsage();
      return 0;
    default:
      console.error(`gate: unknown command \`${command}\`\n`);
      printUsage();
      return 1;
  }
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  process.exitCode = await main(process.argv.slice(2));
}
