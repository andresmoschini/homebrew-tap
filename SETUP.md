# Setup

Everything in this repository is written and committed locally, and the manifests already carry the
real checksums of `v0.1.4`, so nothing below is a placeholder. What is left is publishing the
repository and connecting it to the release workflow of the main project.

The commands are written for Git Bash on Windows (MINGW64), which is the shell this repository was
prepared in. On macOS or Linux the paths change and the commands do not.

## 1. Review the checksums

The five SHA-256 values in `Formula/monospace.rb` and `bucket/monospace.json` are the published
checksums of `v0.1.4`. The script re-reads them and rewrites both files, so running it changes
nothing:

```sh
cd /c/Users/amoschini/projects/monospace-homebrew-tap
./scripts/update-monospace.sh 0.1.4
git diff --stat
```

The second command should print nothing. To start from the release page instead of what is already
in the files, download the checksums first and point the script at the directory:

```sh
mkdir -p dist
gh release download v0.1.4 --repo andresmoschini/monospace \
  --pattern "*.sha256" --dir dist
./scripts/update-monospace.sh v0.1.4 dist
```

To check the archives themselves, download one beside its `.sha256` file and let `sha256sum` read
it:

```sh
gh release download v0.1.4 --repo andresmoschini/monospace \
  --pattern "monospace-v0.1.4-x86_64-pc-windows-msvc.zip*" --dir dist
(cd dist && sha256sum -c monospace-v0.1.4-x86_64-pc-windows-msvc.zip.sha256)
```

`dist/` is ignored by git. Delete it when you are done.

## 2. Publish the repository

The repository exists locally with a first commit on `main` and no remote. Create the public
repository, attach it as `origin` and push:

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
git commit -m "Update the monospace manifests"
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

Add the following steps at the end of the `publish` job in
`andresmoschini/monospace/.github/workflows/release.yml`, after the `Create the release` step. The
job already downloads every artifact into `dist/`, and the `.sha256` files are among them, so the
script reads the checksums the release was just made with.

```yaml
- name: Check out the Homebrew and Scoop tap
  uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1
  with:
    repository: andresmoschini/homebrew-tap
    path: tap
    token: ${{ secrets.HOMEBREW_TAP_TOKEN }}

- name: Install the Node version the tap uses
  uses: actions/setup-node@8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce # v7.2.0
  with:
    node-version-file: tap/.nvmrc

- name: Update the tap manifests
  shell: bash
  run: tap/scripts/update-monospace.sh "${GITHUB_REF_NAME}" dist

- name: Check the updated manifests against the release
  shell: bash
  run: node tap/tools/gate.mjs check --online manifests

- name: Commit and push the tap
  shell: bash
  working-directory: tap
  run: |
    git config user.name "github-actions[bot]"
    git config user.email "41898282+github-actions[bot]@users.noreply.github.com"
    git add Formula/monospace.rb bucket/monospace.json
    if git diff --cached --quiet; then
      echo "The tap is already at ${GITHUB_REF_NAME}; nothing to commit."
      exit 0
    fi
    git commit -m "monospace ${GITHUB_REF_NAME}"
    git push origin HEAD:main
```

The script accepts the tag with its `v` (`v0.1.5`) or without it (`0.1.5`), and it is idempotent: a
re-run of the job on the same tag finds nothing to commit. Its second argument, `dist`, is read from
the working directory of the step, which is the root of the main repository. The last check before
the commit reads the tap's own `.nvmrc`, runs the `manifests` and `online` steps only, and fails the
release rather than pushing a formula whose asset or checksum is not on the release page.

## 6. Announce the packages in the main project

Once step 3 works on each platform, add the commands where people look for them.

- `README.md` of `andresmoschini/monospace`, in the `## Install` section, above
  `cargo install monospace`: a Homebrew block with `brew tap andresmoschini/tap` and
  `brew install andresmoschini/tap/monospace`, and a Scoop block with
  `scoop bucket add andresmoschini https://github.com/andresmoschini/homebrew-tap` and
  `scoop install andresmoschini/monospace`.
- `site/index.html` of `andresmoschini/monospace`, in the `Download & installation` section: the
  same two blocks, either as two new cards beside the existing Windows, macOS and Linux cards or as
  one card that offers both package managers. The existing cards' `data-download-platform`
  attributes are read by `site/config.js`, so leave them in place and add nothing that script does
  not expect.
- `README.md` of this repository already lists both, so it needs no change.

## Checklist

- [ ] `node tools/gate.mjs check` passes locally.
- [ ] The `CI` and `Packages` workflows are green on `main`.
- [ ] `./scripts/update-monospace.sh 0.1.4` leaves both manifests unchanged.
- [ ] The first commit is on `main` and the tree is clean.
- [ ] The repository is public and pushed to `andresmoschini/homebrew-tap`.
- [ ] `scoop install ./bucket/monospace.json` followed by `monospace` opens the editor.
- [ ] `brew install andresmoschini/tap/monospace`, `brew test` and `brew audit --strict --online`
      pass on macOS and Linux.
- [ ] `HOMEBREW_TAP_TOKEN` is set on `andresmoschini/monospace`, with `Contents: Read and write` on
      this repository and nothing else.
- [ ] The steps of section 5, including `actions/setup-node` and the `--online` check, are in
      `release.yml`.
- [ ] A test release updates this repository without a manual pull request.
- [ ] The install commands are in the main `README.md` and on the landing page.
