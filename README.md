# Monospace tap

Homebrew formula and Scoop bucket for [monospace](https://github.com/andresmoschini/monospace), an
interactive terminal editor for ASCII and Unicode box-drawing diagrams.

Both package managers install the pre-built binary of the same release. Each archive and its SHA-256
checksum are published on the [release page](https://github.com/andresmoschini/monospace/releases).

## Install with Homebrew (macOS and Linux)

```sh
brew install andresmoschini/tap/monospace
```

Then run `monospace` in a terminal. Homebrew installs `monospace`, the interactive terminal editor;
`monospace-cli`, the non-interactive renderer, is published on crates.io only.

## Install with Scoop (Windows)

```sh
scoop bucket add andresmoschini https://github.com/andresmoschini/homebrew-tap
scoop install andresmoschini/monospace
```

Then run `monospace` in Windows Terminal, PowerShell or Command Prompt. Scoop installs the same
terminal editor, not `monospace-cli`.

## Upgrade

```sh
brew update && brew upgrade monospace
```

```sh
scoop update monospace
```

## Development

The formula, the Scoop manifest, and the Node modules in `tools/` that render and check them are the
product. The gate and the tests exist to keep them honest.

Almost every commit is created by the `tap` job of the release workflow in
[andresmoschini/monospace](https://github.com/andresmoschini/monospace); manual changes are rare.
[`AGENTS.md`](AGENTS.md) describes that workflow and the checks a hand edit has to keep on its own.

### Prerequisites

- Node.js 26, the version in `.nvmrc`.
- Ruby, for `ruby -c`.

`node tools/gate.mjs check` refuses to start when one of them is missing. It never skips a step
quietly: a missing tool is a failure with the command that installs it.

### Setup

```sh
node tools/gate.mjs setup
```

This checks `.nvmrc` and points Git at `.githooks`, so the `pre-commit` hook runs. It is fully
offline and installs no packages. A session installs the same hook when it starts, whichever harness
it is — Claude Code through `.claude/settings.json`, Antigravity through `.agents/hooks.json`,
OpenCode through its plugin.

### Checks

```sh
node tools/gate.mjs check             # the whole gate, offline
node tools/gate.mjs check manifests   # only the named steps
node tools/gate.mjs check --online    # also compare with the published release
node tools/gate.mjs help
```

The offline gate runs five steps: `ruby -c` on the formula, agreement between the two manifests, the
install commands and local links in this README and in `SETUP.md`, idempotency of
`tools/update-monospace.mjs`, and `node --test tests`.

`--online` is a separate step because the network is not a property of the tree: it compares every
checksum with the published `.sha256` and checks that each asset exists. The `Packages` workflow
installs the packages themselves, on every platform they support, and on `main` it waits for `CI` to
pass, so a red gate does not start five installs.

### Changing the tap by hand

There is no Prettier, end-of-line, EditorConfig, markdownlint, cspell or commitlint step. When you
edit by hand, keep LF endings, two-space indentation, a final newline and English prose, write a
Conventional Commit message, and check links outside this README and `SETUP.md` yourself. The
formula and the bucket are deterministic output of `tools/update-monospace.mjs`, so regenerate them
instead of editing them. Review any workflow change for valid YAML, pinned action SHAs and
permissions; there is no `actionlint`.

## Links

- [Project repository](https://github.com/andresmoschini/monospace)
- [Landing page](https://andresmoschini.github.io/monospace/)
- [Releases](https://github.com/andresmoschini/monospace/releases)

## License

[MIT](LICENSE)
