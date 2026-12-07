// Installs this repository's git hooks at the start of an OpenCode session.
//
// `node tools/gate.mjs setup` does the same thing for anyone working without a session, and the
// README says so. This file closes the gap for the other case: a session that starts in a fresh
// clone and commits before anyone has run setup. A commit made with the hooks absent runs no gate
// and says nothing, which is worse than a hook that fails loudly.
//
// OpenCode V2 loads a default export carrying an `id` and a `setup` function. There is deliberately
// no `import { Plugin } from "@opencode/plugin"`: this repository does not install that package, and
// the loader only requires the shape. `Plugin.define` is the identity function.
//
// `--local` and `-C` together mean a session whose working directory is not a checkout writes
// nothing, instead of a bare `git config` setting the global hooks path for every repository.

const HOOKS_PATH = ".githooks";

export default {
  id: "monospace-tap.git-hooks",
  async setup(ctx) {
    const directory = ctx.location.directory;
    try {
      const child = Bun.spawn(
        ["git", "-C", directory, "config", "--local", "core.hooksPath", HOOKS_PATH],
        { stdout: "ignore", stderr: "pipe" },
      );
      const code = await child.exited;
      if (code !== 0) {
        throw new Error(await new Response(child.stderr).text());
      }
      console.log(`[tap] git hooks installed: core.hooksPath=${HOOKS_PATH} in ${directory}`);
    } catch (error) {
      // Logged and swallowed: a hook installer that can stop a session is worse than the gap it
      // closes. CI runs the same gate and is the boundary that actually holds.
      console.warn(
        `[tap] could not set core.hooksPath; commits from this session run no gate.\n` +
          `  ${error}\n  Run: git config core.hooksPath ${HOOKS_PATH}`,
      );
    }
  },
};
