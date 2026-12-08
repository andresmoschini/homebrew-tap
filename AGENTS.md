# AGENTS.md

OpenCode, Claude Code and Antigravity read this file at the start of every session. It and
[`README.md`](README.md) are the two entry points: the README holds the product and the commands,
and this file holds what a change is here and the harness details no other document covers.

**Prefer naming a file to repeating a value.** A count copied here goes stale in the next change and
nothing fails when it does; a name like "the table in `README.md`" keeps pointing at the truth.

## What this repository is

`Formula/monospace.rb`, `bucket/monospace.json`, and the Node modules in `tools/` that render and
check them are the product. Both manifests install the pre-built binary of the same monospace
release, and `tools/update-monospace.mjs` rewrites them from that release's published checksums. The
gate and the tests exist to keep them honest. **The checksums are not values to edit by hand**: a
wrong one is a broken install, and the updater is what keeps both manifests on the same release.

## Who writes the commits

Almost every commit here is created by the `tap` job of the release workflow in
`andresmoschini/monospace`. On every tag that job:

- checks this repository out with `HOMEBREW_TAP_TOKEN`;
- runs `node tap/tools/update-monospace.mjs "${GITHUB_REF_NAME}" dist` from the root of the main
  repository, so the checksums come from the release it just built;
- runs `node tools/gate.mjs check --online` inside the `tap` checkout;
- commits `chore(monospace): release <tag>` and pushes.

Manual changes are rare: a documentation fix, an improvement to the gate or the updater, a workflow
or dependency bump. When you make one, the precautions below matter more than usual because the
gate is deliberately small.

## What a change is

One focused commit at a time, in Conventional Commits: `feat` and `fix` for behavior, `docs`,
`chore`, `test` and `ci` for the rest. There is no `commit-msg` hook and no `commitlint`, so the
convention is yours to keep.

The pull request body is the record: fill every section of
[`.github/pull_request_template.md`](.github/pull_request_template.md), and say which monospace
release a manifest moves to. A change that only renews a checksum is not the place to also change
the updater, and an updater change is not the place to also move the manifest.

There are no specs and no branch suffixes here: this repository has no behavior of its own beyond
the files above, and a manifest that installs is the whole contract.

## Manual edits: what the gate no longer checks

The gate runs `ruby -c`, the manifest agreement check, the README check, the updater's idempotency,
and `node --test tests`. It does not run Prettier, an end-of-line check, `editorconfig-checker`,
`markdownlint`, `cspell`, `commitlint` or `actionlint`. Keep these by hand:

- **Formatting.** Every file is UTF-8 with LF endings, two-space indentation, and a final newline.
  `.gitattributes` and `.editorconfig` describe that, but nothing enforces it. The formula and the
  bucket are deterministic output of `tools/update-monospace.mjs`, so regenerate them instead of
  editing them; the `Packages` workflow runs `brew style` and `brew audit --strict` over the
  formula.
- **Prose.** Write clear English in Markdown, and check by hand any link outside `README.md` and
  `SETUP.md`: the `readme` step only resolves links in those two files. Spell-check names and
  jargon yourself.
- **Commit messages.** Keep writing Conventional Commits even though no hook validates them.
- **Workflows.** Review any change under `.github/workflows/` with extra care: YAML syntax, action
  SHAs pinned beside a version comment, the permissions each job needs, and the pair of
  `pull_request.paths` and the `changed` regex in `packages.yml`, which must watch the same files.
  There is no `actionlint`.

## Commands

```sh
node tools/gate.mjs check             # the whole gate, offline
node tools/gate.mjs check manifests   # only the named steps
node tools/gate.mjs check --online    # also compare with the published release
node tools/gate.mjs setup             # check .nvmrc and set core.hooksPath
node tools/gate.mjs help
```

`check` refuses to start when a tool is missing, and names the command that installs it; it never
skips a step quietly. Iterate with the named steps and the tests, and reserve the whole gate for the
commit and the pull request.

## The rules, and where they live

`README.md` holds the installation and development rules; they are not repeated here. The ones worth
knowing exist:

- **Language.** Everything that lands in the repository — code, comments, `README`, commit messages,
  pull request bodies, command output — is **English**. Conversation with the maintainer may be in
  any language.
- **The gate is the only definition of green.** `.githooks/pre-commit` and
  `.github/workflows/ci.yml` run `node tools/gate.mjs check` and nothing else. A new check is added
  to `GATE` in [`tools/gate.mjs`](tools/gate.mjs), never to one of the two callers, or passing
  locally and passing in CI stop meaning the same thing.
- **The gate is offline by default.** The network is not a property of the tree, so `--online` is a
  flag and `Packages` is a separate workflow, not a step of `check`.
- **The toolchain is pinned.** Node comes from `.nvmrc`. The gate and the updater use only the
  standard library, so there is no npm dependency and no lockfile to install.
- **`git commit --no-verify` is never used, by hand or by the `tap` job.** When the hook fails, fix
  the cause or stop and report. A bypassed gate is worse than no gate, because the log then claims a
  green history that was never checked. Manual commits run the `pre-commit` hook; the `tap` job
  never configures hooks in its fresh checkout but runs the whole gate with `--online` on the same
  tree one step earlier, and this repository's CI runs it again on the push.

## Habits the gate cannot check

- **Say it in the first paragraph when the code and a document disagree.** Do not reconcile
  silently, and do not change one to match the other without asking which of the two is wrong.
- **A claim is measured before it is written.** The updater is run and its diff read; the checksum
  is compared with the release page; behavior is observed, then recorded.

## Harness integrations

`.opencode/plugins/install-git-hooks.js` sets `core.hooksPath` at the start of an OpenCode session.
`.claude/settings.json` configures Claude Code and `.agents/hooks.json` configures Antigravity; both
install the same `pre-commit` hook at session start. `pre-commit` is the only hook, and it runs
`node tools/gate.mjs check`.

- **A missing log line is usually not the API moving.** A plugin that cannot resolve an import dies
  before its `setup` runs. A default export carrying `id` and `setup` is the whole contract, and
  `install-git-hooks.js` deliberately imports nothing so there is no resolution to fail.
- **A reload unloads a plugin without warning.** Anything that checks out these files, a rebase
  among them, drops them until they load again.

## Running a session

Every call re-reads the whole context, so a session costs its length squared. Four habits follow:

- **Read the part, not the file.** Take a line range, or search with context. `tools/gate.mjs` is
  long enough that opening it whole is a decision.
- **Iterate with the named steps**, `node --test tests` and the test files while the change is
  moving, and reserve the whole gate for the commit.
- **Do not poll background tasks.** Stop tool calls and let the harness wake the session when the
  command finishes.
- **Keep sessions scoped.** One session per distinct task; start a new one when the scope changes.

## Known gaps

- **Conventional Commits are not enforced.** There is no `commit-msg` hook and no `commitlint`, so a
  commit made anywhere gets no convention check, and CI does not catch it either.
- **The hooks are installed by a session or by `setup`.** A plain terminal in a clone where neither
  has run commits with no hooks at all, and nothing says so. Check yours with
  `git config core.hooksPath`; CI is the boundary that holds regardless.
- **`pre-commit` checks the working tree, not what you staged.** With unstaged changes present, or
  after `git add -p`, it verifies files that are not exactly the ones being committed. Stashing to
  close that gap risks losing work, which is the worse failure.
- **Only `README.md` and `SETUP.md` have their links checked.** The `readme` step resolves every
  local link in those two files; a link in `AGENTS.md` or any other document that points at a
  missing file passes, and no Markdown linter checks anchors or structure.
- **Formatting, spelling and workflow syntax are by hand.** No Prettier, end-of-line, EditorConfig,
  markdownlint, cspell or actionlint step runs, so a CRLF file, a typo or a malformed workflow
  reaches CI unless the author caught it.
