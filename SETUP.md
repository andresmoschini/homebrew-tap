# Setup

The manifests carry the published checksums of the release they name, so nothing below is a
placeholder. The repository is published at `andresmoschini/homebrew-tap`; sections 2, 4 and 6
record how it was created and announced, and sections 1, 3 and 5 are how to check and update it.

The commands are written for Git Bash on Windows (MINGW64), which is the shell this repository was
prepared in. On macOS or Linux the paths change and the commands do not.

## 1. Review the checksums

The five SHA-256 values in `Formula/monospace.rb` and `bucket/monospace.json` are the published
checksums of the release those files name. The updater re-reads them and rewrites both files, so
running it changes nothing:

```sh
cd /c/Users/amoschini/projects/monospace-homebrew-tap
version="$(sed -n 's#.*releases/download/v\([0-9.]*\)/.*#\1#p' Formula/monospace.rb | head -1)"
node tools/update-monospace.mjs "${version}"
git diff --stat
```

The version is read from an asset URL rather than from a `version` line, because the formula has
none: Homebrew reads it from the URL too, and `brew audit --strict` refuses a line that repeats what
it can scan.

The second command should print nothing. To start from the release page instead of what is already
in the files, download the checksums first and point the updater at the directory:

```sh
mkdir -p dist
gh release download "v${version}" --repo andresmoschini/monospace \
  --pattern "*.sha256" --dir dist
node tools/update-monospace.mjs "v${version}" dist
```

To check the archives themselves, download one beside its `.sha256` file and let `sha256sum` read
it:

```sh
gh release download "v${version}" --repo andresmoschini/monospace \
  --pattern "monospace-v${version}-x86_64-pc-windows-msvc.zip*" --dir dist
(cd dist && sha256sum -c "monospace-v${version}-x86_64-pc-windows-msvc.zip.sha256")
```

`dist/` is ignored by git. Delete it when you are done.

## 2. Publish the repository

The repository is published at `andresmoschini/homebrew-tap`. These are the commands that created
it, if it ever has to be rebuilt from scratch:

```sh
cd /c/Users/amoschini/projects/monospace-homebrew-tap
gh repo create andresmoschini/homebrew-tap --public --source=. --remote=origin \
  --description "Homebrew formula and Scoop bucket for monospace"
git push -u origin main
```

If you would rather commit again before pushing:

```sh
git status
git add -A
git commit -m "chore: update the monospace manifests"
```

## 3. Try the packages

### Windows with Scoop

Scoop can install from the local manifest before the repository is pushed, which is the fastest way
to check the manifest itself:

```sh
scoop install ./bucket/monospace.json
monospace
scoop uninstall monospace
```

`monospace` with no arguments opens the interactive editor, so quit it with `Ctrl+Q` or the `File`
menu. Once the repository is public, test the published bucket instead:

```sh
scoop bucket add andresmoschini https://github.com/andresmoschini/homebrew-tap
scoop install andresmoschini/monospace
monospace
scoop uninstall monospace
```

### macOS and Linux with Homebrew

The formula reads the shell's architecture, so one run covers the target of the machine it runs on.
Run it once on each kind of machine you have:

```sh
brew tap andresmoschini/tap
brew install andresmoschini/tap/monospace
brew test andresmoschini/tap/monospace
brew audit --strict --online andresmoschini/tap/monospace
brew uninstall monospace
```

`brew test` runs the `test do` block of the formula. That block does not use `--version`, because
the binary has no such flag: it takes `usage: monospace [path]` and draws its version in the
interface. The block passes an extra argument instead, which is rejected before the terminal is
taken, and asserts the usage line on stderr with exit code 1.

## 4. Create the token that lets the main repository update this one

The release workflow of `andresmoschini/monospace` needs to push here, so it needs a token of its
own. A fine-grained personal access token scoped to this repository is the narrowest one that works.

1. Open <https://github.com/settings/personal-access-tokens/new>.
2. Set a name such as `homebrew-tap-updates` and an expiration you are willing to renew.
3. Under `Resource owner`, choose `andresmoschini`, then `Only select repositories` and
   `andresmoschini/homebrew-tap`.
4. Under `Repository permissions`, set `Contents` to `Read and write`. Leave the rest at
   `No access`; `Metadata` becomes `Read-only` on its own.
5. Generate the token and copy it.

Store it as a secret on the main repository, pasting it at the prompt:

```sh
gh secret set HOMEBREW_TAP_TOKEN --repo andresmoschini/monospace
```

Check that it is there, without printing it:

```sh
gh secret list --repo andresmoschini/monospace
```

## 5. Update the tap from every release

The `tap` job of `andresmoschini/monospace/.github/workflows/release.yml` does this on every tag: it
checks this repository out with `HOMEBREW_TAP_TOKEN`, rewrites both manifests from the checksums the
release just published, runs the whole gate with `--online`, and pushes the commit. It is a job of
its own rather than a step of `publish`, so a tap failure does not withhold crates.io.

The updater accepts the tag with or without the leading `v`, and it is idempotent: a re-run of the
job on the same tag finds nothing to commit. The command the job runs is
`node tap/tools/update-monospace.mjs "${GITHUB_REF_NAME}" dist`, from the root of the main
repository: the checksums directory is resolved against that working directory, while the two
manifests are resolved against the `tap` checkout the script belongs to. The gate then runs in the
checked-out tap with nothing beyond Node and Ruby, the same environment the tap's CI provides, so
the commit that is pushed is one the tap's own `CI` would pass.

## 6. Announce the packages in the main project

Once step 3 works on each platform, add the commands where people look for them.

- `README.md` of `andresmoschini/monospace`, in the `## Install` section, above
  `cargo install monospace`: `brew install andresmoschini/tap/monospace` for macOS and Linux, and
  the Scoop block with
  `scoop bucket add andresmoschini https://github.com/andresmoschini/homebrew-tap` and
  `scoop install andresmoschini/monospace` for Windows. Both install the interactive `monospace`
  binary, not `monospace-cli`, and the text says so.
- `site/index.html` of `andresmoschini/monospace`, in the `Download & installation` section: the
  same two blocks, either as two new cards beside the existing Windows, macOS and Linux cards or as
  one card that offers both package managers. The existing cards' `data-download-platform`
  attributes are read by `site/config.js`, so leave them in place and add nothing that script does
  not expect.
- `README.md` of this repository already lists both, so it needs no change.

## Checklist

- [x] `node tools/gate.mjs check` passes locally.
- [x] The `CI` and `Packages` workflows are green on `main`.
- [x] The idempotency command in section 1 leaves both manifests unchanged.
- [x] The first commit is on `main` and the tree is clean.
- [x] The repository is public and pushed to `andresmoschini/homebrew-tap`.
- [ ] `scoop install ./bucket/monospace.json` followed by `monospace` opens the editor.
- [ ] `brew install andresmoschini/tap/monospace`, `brew test` and `brew audit --strict --online`
      pass on macOS and Linux.
- [x] `HOMEBREW_TAP_TOKEN` is set on `andresmoschini/monospace`, with `Contents: Read and write` on
      this repository and nothing else.
- [x] The `tap` job of section 5 is in `release.yml` and runs the whole gate with `--online`.
- [x] A test release updates this repository without a manual pull request.
- [x] The install commands are in the main `README.md` and on the landing page.
