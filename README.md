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

The formula, the Scoop manifest and the scripts that rewrite them are the product. The gate and the
tests exist to keep them honest.

### Prerequisites

- Node.js 26, the version in `.nvmrc`, with npm.
- Ruby, for `ruby -c`.
- `shellcheck`, `shfmt` 3.15.0 and `actionlint`.
- `bash`; on Windows, Git Bash provides it.

`node tools/gate.mjs check` refuses to start when one of them is missing. It never skips a step
quietly: a missing tool is a failure with the command that installs it.

### Setup

```sh
node tools/gate.mjs setup
```

This runs `npm ci`, downloads the binary that the `editorconfig-checker` wrapper fetches on first
use, writes the stamp that ties `node_modules` to `package-lock.json`, and points Git at
`.githooks`, so the pre-commit and commit-msg hooks run. Setup needs the network once; `check` does
not. A session installs the same hooks when it starts, whichever harness it is — Claude Code through
`.claude/settings.json`, Antigravity through `.agents/hooks.json`, OpenCode through its plugin — and
a commit made from one records the session id as a trailer. [`AGENTS.md`](AGENTS.md) has the
details.

### Checks

```sh
node tools/gate.mjs check             # the whole gate, offline
node tools/gate.mjs check manifests   # only the named steps
node tools/gate.mjs check --online    # also compare with the published release
node tools/gate.mjs fix               # run every fixer that can repair what it finds
node tools/gate.mjs help
```

The offline gate covers line endings, EditorConfig, Prettier, markdownlint, cspell, `ruby -c`,
`shellcheck`, `shfmt`, `actionlint`, agreement between the two manifests and the update script, the
install commands in this README, idempotency of the update script, and `node --test tests`.

`--online` is a separate step because the network is not a property of the tree: it compares every
checksum with the published `.sha256` and checks that each asset exists. The `Packages` workflow
installs the packages themselves, on every platform they support, and on `main` it waits for `CI` to
pass, so a red gate does not start five installs.

## Links

- [Project repository](https://github.com/andresmoschini/monospace)
- [Landing page](https://andresmoschini.github.io/monospace/)
- [Releases](https://github.com/andresmoschini/monospace/releases)

## License

[MIT](LICENSE)
