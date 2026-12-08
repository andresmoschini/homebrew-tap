## What changed

<!-- One or two sentences. If this updates a manifest, name the monospace release it moves to. -->

## Checklist

- [ ] `node tools/gate.mjs check` passes locally.
- [ ] If a manifest changed, `node tools/gate.mjs check --online manifests` passes.
- [ ] If `tools/update-monospace.mjs` or `tools/manifests.mjs` changed, `node tools/gate.mjs check idempotent` passes.
- [ ] `README.md` still names the commands a user runs to install the package.
- [ ] For a hand edit: files keep LF endings and two-space indentation, the commit follows
      Conventional Commits, and any workflow change was reviewed for valid YAML, pinned action
      SHAs, permissions, and the `paths`/`changed` pair in `packages.yml`.
