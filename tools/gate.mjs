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
// **No dependencies of its own.** The gate orchestrates subprocesses with the standard library.
// npm installs the formatters it calls, and `.nvmrc` pins the Node that runs it.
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
import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import { checkEol, fixEol, idempotencyProblems, readmeProblems, resolveBash } from "./checks.mjs";
import { assetUrl, checksumUrl, manifestProblems, parseFormula, TARGETS } from "./manifests.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const NODE_TOOLING_STAMP = path.join(ROOT, "node_modules", ".tap-installed-lockfile.json");

/** Every shell script the repository carries, so a new one is checked without touching the gate. */
const SHELL_SCRIPTS = readdirSync(path.join(ROOT, "scripts"))
  .filter((name) => name.endsWith(".sh"))
  .sort()
  .map((name) => `scripts/${name}`);

/**
 * The wrapper package downloads this binary on first use, so `setup` warms it and the gate refuses
 * to run without it. Otherwise the first `check` on a fresh clone would need the network while
 * claiming to be offline.
 */
const EDITORCONFIG_BINARY = path.join(
  ROOT,
  "node_modules",
  "editorconfig-checker",
  "bin",
  "latest",
  process.platform === "win32" ? "editorconfig-checker.exe" : "editorconfig-checker",
);

const INSTALL_HINTS = {
  ruby: "scoop install ruby, brew install ruby, or apt-get install ruby",
  shellcheck: "scoop install shellcheck, brew install shellcheck, or apt-get install shellcheck",
  shfmt: "scoop install shfmt, brew install shfmt, or go install mvdan.cc/sh/v3/cmd/shfmt@v3.15.0",
  actionlint:
    "scoop install actionlint, brew install actionlint, or go install github.com/rhysd/actionlint/cmd/actionlint@v1.7.12",
  bash: "install Git for Windows, or set GATE_BASH to a bash executable",
  git: "install Git",
};

const NODE_TOOLING = "node-tooling";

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

/** Runs a console script through Node's own entry point, which also works on Windows. */
function runNodeTool(packageName, arguments_) {
  const manifestPath = path.join(ROOT, "node_modules", packageName, "package.json");
  if (!existsSync(manifestPath)) {
    return [`\`${packageName}\` is not installed; run \`node tools/gate.mjs setup\``];
  }

  let manifest;
  try {
    manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
  } catch (error) {
    return [`\`${packageName}\` has an unreadable package.json: ${error.message}`];
  }

  let entry = manifest.bin;
  if (entry !== null && typeof entry === "object") {
    entry = Object.values(entry)[0];
  }
  if (typeof entry !== "string") {
    return [`\`${packageName}\` declares no \`bin\` entry`];
  }

  const executable = path.join(path.dirname(manifestPath), entry);
  const result = spawnSync(process.execPath, [executable, ...arguments_], {
    cwd: ROOT,
    stdio: "inherit",
  });
  if (result.error) {
    return [`could not run \`${packageName}\`: ${result.error.message}`];
  }
  if (result.status !== 0) {
    return [`\`${packageName} ${arguments_.join(" ")}\` exited with status ${result.status}`];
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

function toolingProblems() {
  const lockfile = path.join(ROOT, "package-lock.json");
  if (!existsSync(lockfile)) {
    return ["package-lock.json is missing; run `npm install` once to create it"];
  }
  if (!existsSync(NODE_TOOLING_STAMP)) {
    return ["the Node tooling is not installed; run `node tools/gate.mjs setup`"];
  }

  const expected = createHash("sha256").update(readFileSync(lockfile)).digest("hex");
  const installed = readFileSync(NODE_TOOLING_STAMP, "utf8").trim();
  if (expected !== installed) {
    return [
      "the installed Node tooling does not match package-lock.json; run `node tools/gate.mjs setup`",
    ];
  }
  return [];
}

function preconditions(selected) {
  const problems = [...nodeVersionProblems()];
  const needs = new Set(selected.flatMap((step) => step.needs));

  if (needs.has(NODE_TOOLING)) {
    problems.push(...toolingProblems());
  }

  if (
    needs.has(NODE_TOOLING) &&
    selected.some((step) => step.name === "editorconfig") &&
    !existsSync(EDITORCONFIG_BINARY)
  ) {
    problems.push(
      "editorconfig-checker's binary is not installed; run `node tools/gate.mjs setup`",
    );
  }

  for (const tool of ["ruby", "shellcheck", "shfmt", "actionlint", "git"]) {
    if (needs.has(tool) && !hasCommand(tool)) {
      problems.push(`\`${tool}\` was not found on PATH (${INSTALL_HINTS[tool]})`);
    }
  }

  if (needs.has("bash") && resolveBash() === null) {
    problems.push(`\`bash\` was not found on PATH (${INSTALL_HINTS.bash})`);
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

function nodeStep(name, packageName, arguments_) {
  return {
    name,
    needs: [NODE_TOOLING],
    run: () => runNodeTool(packageName, arguments_),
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
  {
    name: "eol",
    needs: ["git"],
    run: () => checkEol(ROOT),
  },
  nodeStep("editorconfig", "editorconfig-checker", []),
  nodeStep("prettier", "prettier", ["--check", "--ignore-unknown", "."]),
  nodeStep("markdownlint", "markdownlint-cli2", []),
  nodeStep("cspell", "cspell", ["--no-progress", "--gitignore", "--cache", "**"]),
  spawnStep("ruby", "ruby", ["-c", "Formula/monospace.rb"], ["ruby"]),
  spawnStep("shellcheck", "shellcheck", ["--color=never", ...SHELL_SCRIPTS], ["shellcheck"]),
  spawnStep("shfmt", "shfmt", ["-d", "-i", "2", "-ci", ...SHELL_SCRIPTS], ["shfmt"]),
  spawnStep("actionlint", "actionlint", [], ["actionlint"]),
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
    needs: ["bash"],
    run: () => idempotencyProblems(ROOT),
  },
  {
    name: "tests",
    needs: ["bash"],
    run: runTests,
  },
];

/**
 * The steps that can fix what they find, in the order they must run.
 *
 * Content formatters run first; `editorconfig` after them because it otherwise only confirms what
 * they already left clean; `eol` last because it owns the one concern every step above writes into.
 */
export const FIX = [
  nodeStep("prettier", "prettier", ["--write", "--ignore-unknown", "."]),
  nodeStep("markdownlint", "markdownlint-cli2", ["--fix"]),
  spawnStep("shfmt", "shfmt", ["-w", "-i", "2", "-ci", "scripts/update-monospace.sh"], ["shfmt"]),
  nodeStep("editorconfig", "editorconfig-checker", ["-fix"]),
  {
    name: "eol",
    needs: ["git"],
    run: () => fixEol(ROOT),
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
// The session trailer
// ---------------------------------------------------------------------------

/**
 * The trailer each client's session id becomes, the variable it arrives in, and the shape of an id.
 *
 * Three clients, three variables, three trailer keys, because no client's id can resume another:
 * one key whose shape depended on the client would make a commit's provenance unreadable after the
 * fact. Claude Code exports `CLAUDE_CODE_SESSION_ID` and Antigravity exports
 * `ANTIGRAVITY_CONVERSATION_ID` into the environment of their shell tools. OpenCode exports nothing
 * of the kind - measured, not assumed: the only `OPENCODE_*` variable in a session's environment is
 * `OPENCODE_TERMINAL` - so `.opencode/plugins/session-trailer.js` captures the id and injects
 * `MONOSPACE_TAP_SESSION_ID` into the shells the agent spawns. `git commit` runs as a child of that
 * shell and this gate as a child of git, so in all three cases the value is inherited and is always
 * the session that is committing. Reading it from a transcript file instead would be a guess:
 * several sessions can be open on one checkout, and "the newest transcript" is not the same thing
 * as "the one committing".
 *
 * The ids have two shapes: a Claude Code or Antigravity id is a UUID, and an OpenCode id is `ses_`
 * followed by more alphanumerics, never a UUID. Validating OpenCode against the UUID pattern
 * therefore stamps nothing at all from that harness, silently. The prefix is the whole guard and the
 * width is deliberately not pinned: an exact length would be a claim about OpenCode's internal id
 * scheme, which this repository does not control, and a change to it would stop the stamping
 * silently - one release away.
 */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const SESSION_TRAILERS = [
  { variable: "CLAUDE_CODE_SESSION_ID", key: "Claude-Resume", pattern: UUID },
  { variable: "MONOSPACE_TAP_SESSION_ID", key: "OpenCode-Session", pattern: /^ses_?[A-Za-z0-9]*$/ },
  { variable: "ANTIGRAVITY_CONVERSATION_ID", key: "Antigravity-Conversation", pattern: UUID },
];

/** The trailers the environment calls for, in the order they are written. */
export function sessionTrailers(environment = process.env) {
  return SESSION_TRAILERS.flatMap(({ variable, key, pattern }) => {
    const value = environment[variable];
    return typeof value === "string" && pattern.test(value) ? [{ key, value }] : [];
  });
}

/**
 * Writes the trailers with `git interpret-trailers`, which owns the blank line before them.
 *
 * A trailer rather than a free-standing line: a line that is not a trailer at the end of a message
 * invalidates the entire block, and `git interpret-trailers --parse` then reports none at all.
 *
 * `--if-exists doNothing` keeps `git commit --amend` idempotent, and keeps the session that first
 * wrote the commit rather than the one that touched it last.
 *
 * Failures are returned rather than thrown. When the variable is absent or malformed nothing is
 * stamped and the commit proceeds; a commit with no session trailer is fine, one carrying somebody
 * else's is not, and a commit that fails over this is worse than either.
 */
export function stampSessionTrailers(file, environment = process.env) {
  const problems = [];

  for (const { key, value } of sessionTrailers(environment)) {
    const result = spawnSync(
      "git",
      [
        "interpret-trailers",
        "--in-place",
        "--if-exists",
        "doNothing",
        "--trailer",
        `${key}: ${value}`,
        file,
      ],
      { cwd: ROOT, encoding: "utf8" },
    );
    if (result.error) {
      problems.push(`could not stamp ${key}: ${result.error.message}`);
    } else if (result.status !== 0) {
      const detail = (result.stderr ?? "").trim();
      problems.push(`could not stamp ${key}${detail === "" ? "" : `: ${detail}`}`);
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

function runFix() {
  const problems = preconditions(FIX);
  if (problems.length > 0) {
    console.error("The gate refuses to fix:");
    for (const problem of problems) {
      console.error(`  - ${problem}`);
    }
    console.error("\nNothing was fixed.");
    return 1;
  }

  const remaining = [];
  for (const step of FIX) {
    console.log(`\n--- ${step.name} ---`);
    const stepProblems = step.run();
    if (stepProblems.length > 0) {
      remaining.push(step.name);
      console.error(stepProblems.join("\n"));
    }
  }

  if (remaining.length === 0) {
    console.log(`\nall ${FIX.length} fixers ran clean`);
    return 0;
  }

  console.error(
    `\n${remaining.length} of ${FIX.length} fixers still have something to fix by hand: ` +
      `${remaining.join(", ")}`,
  );
  return 1;
}

function runSetup() {
  const problems = nodeVersionProblems();
  if (problems.length > 0) {
    console.error(problems.join("\n"));
    return 1;
  }

  console.log("\n--- setup: npm ---");
  const result = spawnSync("npm ci --no-audit --no-fund", {
    cwd: ROOT,
    stdio: "inherit",
    shell: true,
  });
  if (result.error) {
    console.error(`could not run npm: ${result.error.message}`);
    return 1;
  }
  if (result.status !== 0) {
    console.error("\n`npm ci` failed. The Node version this repository expects is in .nvmrc.");
    return result.status ?? 1;
  }

  // The wrapper package downloads its Go binary the first time it runs. Doing that here, before the
  // stamp is written, keeps `check` offline: the stamp is only written once the binary is present.
  console.log("\n--- setup: editorconfig-checker ---");
  const editorconfig = runNodeTool("editorconfig-checker", ["--version"]);
  if (editorconfig.length > 0) {
    console.error(editorconfig.join("\n"));
    console.error("\nThe wrapper downloads its binary on first use; setup needs network once.");
    return 1;
  }

  const digest = createHash("sha256")
    .update(readFileSync(path.join(ROOT, "package-lock.json")))
    .digest("hex");
  writeFileSync(NODE_TOOLING_STAMP, `${digest}\n`);
  console.log("\nNode tooling installed");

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

function runCommitMsg(file) {
  if (file === undefined) {
    console.error("gate: `commit-msg` needs the path of the message file");
    return 1;
  }
  if (!existsSync(file) || !statSync(file).isFile()) {
    console.error(`gate: ${file} is not a file`);
    return 1;
  }

  const problems = toolingProblems();
  if (problems.length > 0) {
    console.error(problems.join("\n"));
    return 1;
  }

  // The stamp comes before the lint, so what commitlint validates is what will be committed. A
  // stamp that fails is a warning: the commit's contents are still checked, and losing the trailer
  // is the smaller loss.
  for (const warning of stampSessionTrailers(file)) {
    console.warn(`commit-msg: ${warning}`);
  }

  const lint = runNodeTool("@commitlint/cli", ["--edit", file]);
  if (lint.length > 0) {
    console.error(lint.join("\n"));
    return 1;
  }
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
      "  fix                         Run every step of the gate that can fix what it finds\n" +
      "  setup                       Install the Node tooling the gate needs\n" +
      "  commit-msg <file>           Lint a commit message with commitlint\n" +
      "  help                        Show this message",
  );
}

export async function main(argv) {
  const [command, ...rest] = argv;

  switch (command) {
    case "check":
      return runCheck(rest);
    case "fix":
      if (rest.length > 0) {
        console.error("gate: `fix` takes no arguments. It runs every fixer in order.");
        return 1;
      }
      return runFix();
    case "setup":
      return runSetup();
    case "commit-msg":
      return runCommitMsg(rest[0]);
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
