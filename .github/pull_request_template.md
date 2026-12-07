<!-- markdownlint-disable MD041 -- This file is a pull request body; GitHub supplies the title. -->

## What changed

<!-- One or two sentences. If this updates a manifest, name the monospace release it moves to. -->

## Checklist

- [ ] `node tools/gate.mjs check` passes locally.
- [ ] If a manifest changed, `node tools/gate.mjs check --online manifests` passes.
- [ ] If `scripts/update-monospace.sh` changed, `node tools/gate.mjs check idempotent` passes.
- [ ] `README.md` still names the commands a user runs to install the package.
