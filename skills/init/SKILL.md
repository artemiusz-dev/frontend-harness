---
name: init
description: Sets up frontend-harness in the current project — detects the stack, writes `.claude/frontend-harness.json` with the project's commands and paths, creates docs/PRODUCT.md, docs/DESIGN.md and docs/SECURITY.md, copies the CLAUDE.md and rules templates, without overwriting anything, and checks prerequisites. Run as `/frontend-harness:init`, or `/frontend-harness:init --check` to only report what is detected and what is missing, without writing.
disable-model-invocation: true
---

# Init

`$ARGUMENTS` may contain `--check`: do steps 1 and 5 only, write nothing.

Templates live in this plugin at `${CLAUDE_SKILL_DIR}/../../templates/`, and the config schema and example at `${CLAUDE_SKILL_DIR}/../../config/`. Run everything from the root of the project being set up. **Never overwrite or delete an existing file**, and don't edit `.gitignore` or `CLAUDE.md` without asking.

## Steps

1. **Detect.** Read `package.json` and look for lockfiles and linter configs. Establish:
   - the package manager (`pnpm-lock.yaml` → pnpm, `yarn.lock` → yarn, `bun.lock*` → bun, else npm) and so the command prefix (`pnpm run`, `yarn`, `npm run`);
   - which of `lint`, `lint:fix`, `typecheck`/`type-check`/`tsc`, `build`, `test` exist as scripts, and a script that runs one test file (`{path}` placeholder);
   - whether the `lint` script rewrites files (its body contains `--fix`, `--write` or runs a formatter) — if so, note that a check-only variant is needed for review;
   - eslint, stylelint and prettier configs (`eslint.config.*`, `.eslintrc*`, `.stylelintrc*`, `.prettierrc*`);
   - which of the project docs exist (`paths.productDoc`, `designDoc`, `securityDoc`; default `docs/PRODUCT.md`, `docs/DESIGN.md`, `docs/SECURITY.md`), and whether an older conventions doc (`.claude/docs/component-conventions.md` or `paths.conventionsDoc`) does;
   - the dev server URL, only if a config or script states the port (`server.port` in a Vite config, `-p`/`--port` in a script); otherwise leave it unset.
   Print what you found as a short table.
2. **Existing setup.** If `.claude/frontend-harness.json` already exists, show what it sets and what detection would add, and don't change it unless the user asks. Still do the Project docs item of step 4 when one of the docs is missing or an older conventions doc exists, and the `templates/REVIEW.md` item when the root has no `REVIEW.md`, then go to step 5.
3. **Write the config** (skip under `--check`). Build `.claude/frontend-harness.json` from the example at `${CLAUDE_SKILL_DIR}/../../config/frontend-harness.example.json`, keeping only keys you detected or the user confirmed — an omitted key falls back to detection or the default, so a smaller file ages better. Ask once, in a single `AskUserQuestion`, about what can't be detected: the dev server URL, whether to turn on the `noAiAttribution` hook (default off), and whether a findings-queue file should be created (`paths.knownIssues`). Personal overrides go in `.claude/frontend-harness.local.json`; offer to add that file and the temp directory (`paths.tempDir`, default `.claude/temp/`) to `.gitignore`, and do it only on a yes.
4. **Copy templates** (skip under `--check`). Copy each file only if the destination does not exist (`cp -n`, or check first):
   - `templates/rules/*.md` → `.claude/rules/`. They carry `paths:` globs; tell the user to adjust them to the project's source layout.
   - `templates/docs/subagent-delegation.md` → `.claude/docs/`; `templates/docs/known-issues.md` → the configured `paths.knownIssues`, only if the user asked for a findings queue.
   - **Project docs.** Create each of the three that doesn't exist, following `${CLAUDE_SKILL_DIR}/../project-docs/SKILL.md`: with best practices for the stack in a new project and from the code in an existing one, with one round of questions for what neither can show. Don't overwrite an existing one. If an older conventions doc exists, move its rules into the design doc as that skill says, whether the design doc is new or not. A `SECURITY.md` at the root or in `.github/` is a disclosure policy: leave it where it is.
   - **Doc-count check.** If the findings queue was created, mention that `hooks.verifyDocClaims` can recount its "At a glance" table after every edit (off by default; the config example shows the rows) and enable it only on a yes.
   - `templates/REVIEW.md` → `REVIEW.md` at the root, only if the project has none. Fill in what you can tell from the code and ask the user to check it. `code-reviewer` and the built-in `/code-review` read it from the default branch, so it takes effect once merged.
   - `templates/CLAUDE.md`: if the project has no `CLAUDE.md`, copy it and point out the `<!-- fill in -->` placeholders. If it has one, don't touch it; list which template sections it lacks (Working rules, Project docs, Verification, Write-ups, Subagents, Figma) and offer to append them.
5. **Check prerequisites.** Report each as ok / missing / can't verify, with the fix:
   - `node --version` (the hooks need Node 18+);
   - the `context7` plugin (`claude plugin list`), recommended: the project docs take current library documentation from it. If missing, offer `claude plugin install context7@claude-plugins-official` and run it only on a yes (never under `--check`); without it the official documentation is used;
   - the `figma` and `chrome-devtools-mcp` plugins — `figma` only for the Figma agents, `chrome-devtools-mcp` also for `ui-check`, the browser check of changed UI (`claude plugin list` if that works; otherwise say you can't verify);
   - eslint/stylelint installed in the project (`node_modules/.bin`), since the `lint-fix` hook stays silent without them.
6. **Report.** List what was written, copied and skipped (and why), what the user still has to fill in, and the hooks that are active: `block-env-edit`, `lint-fix`, `dod-before-push` and `project-docs` on by default, `no-ai-attribution` only if enabled.
