# AGENTS.md

OpenCode, Claude Code and Antigravity read this file at the start of every session. It and
[`README.md`](README.md) are the two entry points: the README holds the product and the commands,
and this file holds what a change is here and the harness details no other document covers.

**Prefer naming a file to repeating a value.** A count copied here goes stale in the next change and
nothing fails when it does; a name like "the table in `README.md`" keeps pointing at the truth.

## What this repository is

`Formula/monospace.rb`, `bucket/monospace.json` and the `scripts/` that rewrite them are the
product. Both manifests install the pre-built binary of the same monospace release, and
`scripts/update-monospace.sh` rewrites them from that release's published checksums. The gate and
the tests exist to keep them honest. **The checksums are not values to edit by hand**: a wrong one
is a broken install, and the script is what keeps both manifests on the same release.

## What a change is

One focused commit at a time, in Conventional Commits. Which prefix to use follows from the change:
`feat` and `fix` for the script's behavior, `docs`, `chore`, `test`, `ci` for the rest.

The pull request body is the record: fill every section of
[`.github/pull_request_template.md`](.github/pull_request_template.md), and say which monospace
release a manifest moves to. A change that only renews a checksum is not the place to also change
the script, and a change to the script is not the place to also move the manifest.

There are no specs and no branch suffixes here: this repository has no behavior of its own beyond
the files above, and a manifest that installs is the whole contract.

## Commands

```sh
node tools/gate.mjs check             # the whole gate, offline
node tools/gate.mjs check manifests   # only the named steps
node tools/gate.mjs check --online    # also compare with the published release
node tools/gate.mjs fix               # every fixer that can repair what it finds
node tools/gate.mjs setup             # npm ci, the editorconfig binary, core.hooksPath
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
- **The toolchain is pinned.** Node comes from `.nvmrc`, and every npm dependency is pinned exactly
  with `package-lock.json`. `setup` writes the stamp that ties `node_modules` to the lockfile.
- **`git commit --no-verify` is never used by hand.** When the hook fails, fix the cause or stop and
  report. A bypassed gate is worse than no gate, because the log then claims a green history that
  was never checked. The one caller that passes the flag is the `tap` job of the release workflow in
  `andresmoschini/monospace`, which runs the whole gate with `--online` on the same tree one step
  earlier, so the hook would repeat a check that just passed; this repository's CI runs it again on
  the push.

## Habits the gate cannot check

- **Say it in the first paragraph when the code and a document disagree.** Do not reconcile
  silently, and do not change one to match the other without asking which of the two is wrong.
- **A claim is measured before it is written.** The update script is run and its diff read; the
  checksum is compared with the release page; behavior is observed, then recorded.

## Harness integrations

`.opencode/plugins/` holds the two OpenCode plugins nothing in the gate can execute:
`install-git-hooks.js` sets `core.hooksPath`, and `session-trailer.js` carries the session id.
`.claude/settings.json` configures Claude Code and `.agents/hooks.json` configures Antigravity; both
install the same hooks at session start.

- **A missing log line is usually not the API moving.** A plugin that cannot resolve an import dies
  before its `setup` runs. A default export carrying `id` and `setup` is the whole contract, and a
  local plugin's bare imports resolve from this project's `node_modules`.
- **A reload unloads a plugin without warning.** Anything that checks out these files, a rebase
  among them, drops them until they load again, and a session that loses `session-trailer.js` loses
  the variable with it.
- **The trailer key differs by client and `commit-msg` reads all three.** Claude Code exports
  `CLAUDE_CODE_SESSION_ID`, Antigravity exports `ANTIGRAVITY_CONVERSATION_ID`, and OpenCode exports
  nothing of the kind, so the plugin injects `MONOSPACE_TAP_SESSION_ID` into the shells it spawns. A
  commit made outside an agent shell correctly carries none.
- **`Claude-Session` is not ours.** Claude Code writes that one itself when Remote Control is on,
  carrying a browser URL. It is a different handle on the same conversation, so it gets its own key
  rather than sharing `Claude-Resume`.

List the trailers of a commit with:

```sh
git log -1 --format='%(trailers)'
```

**They are a convenience, not a record.** Transcripts live outside the repository and do not survive
a new machine, so the reasoning that matters belongs in the commit body or the pull request. If a
commit body only makes sense with the transcript open, the body is wrong.

## Running a session

Every call re-reads the whole context, so a session costs its length squared. Four habits follow:

- **Read the part, not the file.** Take a line range, or search with context. `tools/gate.mjs` is
  long enough that opening it whole is a decision.
- **Run `fix` before `check`**, and iterate with the named steps, `node --test tests` and the test
  files while the change is moving.
- **Do not poll background tasks.** Stop tool calls and let the harness wake the session when the
  command finishes.
- **Keep sessions scoped.** One session per distinct task; start a new one when the scope changes.

## Known gaps

- **`commitlint` is not in the gate.** It runs from the `commit-msg` hook, so a commit made where
  the hooks are not installed gets no convention check, and CI does not catch it either.
- **The hooks are installed by a session or by `setup`.** A plain terminal in a clone where neither
  has run commits with no hooks at all, and nothing says so. Check yours with
  `git config core.hooksPath`; CI is the boundary that holds regardless.
- **`pre-commit` checks the working tree, not what you staged.** With unstaged changes present, or
  after `git add -p`, it verifies files that are not exactly the ones being committed. Stashing to
  close that gap risks losing work, which is the worse failure.
- **Only `README.md` and `SETUP.md` have their links checked.** The `readme` step resolves every
  local link in those two files, and markdownlint checks an anchor against the headings of the same
  file; a link in `AGENTS.md` or any other document that points at a missing file passes. Fixing the
  links a change creates is part of writing the change.
