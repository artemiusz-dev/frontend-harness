# Changelog

## 1.2.0 - 2026-12-30

- `dod` stops after three review rounds and asks, instead of repeating until clean. A fix now covers every instance of the same mistake, and settled findings aren't reported again.
- `dod` runs `/code-review` with `--include-pre-existing`, so old bugs next to the change show up again.
- `code-reviewer` follows the project's `REVIEW.md` as the default branch has it; `init` creates one from a new template.

## 1.1.0 - 2026-12-30

- New skill `fix-bug`: reproduce a bug with a failing command before any theory, state the cause with `file:line`, stop after three wrong hypotheses, keep a regression test.

## 1.0.0 - 2026-12-30

- First stable release.
- `ui-check` and `a11y-review`, tried in a real browser on a page with nine planted defects, found all nine. Fixed from that run: the Lighthouse audit no longer asks for an output folder it can't write to, and `ui-check` no longer rates a missing name or label as both High and Medium.
- The `dod-before-commit` hook is now `dod-before-push`, which is what it does. Turn it off with `hooks.dodBeforePush`. The environment variable is now `FRONTEND_HARNESS_DOD_BEFORE_PUSH`. The old names, `hooks.dodBeforeCommit` and `FRONTEND_HARNESS_DOD_BEFORE_COMMIT`, still work.
- **Removed:** the `review.engine` config key, ignored since 0.5.0. A config that still has it runs as before; an editor using the schema will mark the key.

## 0.12.0 - 2026-12-30

- Project docs: `docs/PRODUCT.md`, `docs/DESIGN.md` and `docs/SECURITY.md`. `init` creates them, the new
  `project-docs` skill keeps them current, and `plan-feature`, `plan-review`, `dod` and every agent check work against
  them. `dod` blocks a change that breaks a security rule or leaves a doc false. New config keys: `paths.productDoc`,
  `paths.designDoc`, `paths.securityDoc`, `hooks.projectDocs`.
- The project docs take current library documentation from the `context7` plugin when it is installed, and from the
  official documentation otherwise. `init` offers to install it.
- A change to `SECURITY.md` makes `dod` run at `full`, and removing or relaxing a security rule needs your yes.
- New SessionStart hook `project-docs`: names the docs that exist and the missing ones.
- **Removed:** the `component-conventions` skill and the `.claude/docs/component-conventions.md` doc. Its principles
  and stack presets are now part of `DESIGN.md`. Run `/frontend-harness:init` to move an existing conventions doc.
  `paths.conventionsDoc` is deprecated.

## 0.11.0 - 2026-12-30

- New skill `a11y-review`: an accessibility audit of the pages you name against WCAG 2.2 AA, in a real browser. Reports only.
- Accessibility is part of the gate and of planning: `ui-check` tests changed UI against WCAG 2.2 AA at both `dod` levels, the verdict has an `Accessibility` line, `plan-feature` plans for it and `plan-reviewer` reports a UI plan that ignores it. `templates/CLAUDE.md` asks the same of any plan; add the line to an existing project by hand.

## 0.10.0 - 2026-12-29

- `dod` has two levels and picks one from the diff with `scripts/dod-level.cjs`. A small diff with nothing risky in it gets `short`: the code reviewer, the browser check of changed UI, lint, build and tests. Forms, caching, access checks, storage, dependencies, build config, switched-off tests and large diffs get `full`, which is the gate as before. New config keys: `review.level`, `review.fullPaths`.
- New agent `ui-check`: a browser check of changed UI that needs no Figma design (console and network, narrow screen, keyboard, accessibility, loading, empty and error states). `dod` runs it when the diff changes UI.
- `design-qa` can open its own tab (`list_pages`, `new_page`).
- The evals follow 0.9.0: a plain commit no longer expects the gate, a push does.

## 0.9.0 - 2026-12-29

- `dod-before-commit` no longer holds commits. It holds `git push` and `gh pr create` of code until `dod`
  has run and recorded its verdict, and again when they carry code the verdict did not see. Repeating the
  command does not get through; to skip the gate, order it yourself ("push without dod"). The hook and its
  config key keep their names.
- `dod` starts before a push or a PR, or when asked, not before every commit.
- `dod` records its verdict with `scripts/dod-verdict.cjs`, so it may ask once for permission to run it.

## 0.8.0 - 2026-12-29

- **Removed:** the `pr-review` skill. It does not depend on a frontend stack and now lives only in
  [artemiusz-dev/skills](https://github.com/artemiusz-dev/skills) as `/artemio-skills:pr-review` (0.2.1 or later).
  That copy does not read `paths.tempDir` or `paths.knownIssues`: set `PR_REVIEW_TEMP_DIR` (not
  `FRONTEND_HARNESS_TEMP_DIR`) to move its working files, and name a known-issues file in `CLAUDE.md` if it is not `.claude/docs/known-issues.md`.
  Permission rules for `*/skills/pr-review/scripts/*` keep matching.

## 0.7.2 - 2026-12-29

- `session_digest.cjs --grep` finds text with quotes, backslashes or line breaks. It searched the JSON
  form of a record and could report no match for text that was in the log.
- When nothing matches, `--grep` says how many records with text it searched.

## 0.7.1 - 2026-12-28

- `dod` writes its verdict before a commit, push or PR, not after it.
- A session review finding about what a file says is checked in that file. Commits and the gate are no longer listed as not done.
- `plan-review` replaces a corrected value everywhere in the plan and writes the headings of the brief in the user's language.

## 0.7.0 - 2026-12-27

- `dod` compares finished work with its plan. When every step is done, or a push or PR is requested, the
  new read-only agent `session-reviewer` checks the approved plan against the diff and the log of the
  session. The verdict asks about work the user did not agree to and lists what was not done, assumed
  or claimed without evidence. Only private data that the work copied into the diff blocks a commit.
- `skills/dod/scripts/session_digest.cjs` shortens the local session log for that agent, masks
  credentials and writes only to a private temp directory. The log format is internal to Claude Code:
  if it can't be read, the verdict says that the step did not run.
- New config key `review.sessionReview` (default `true`) turns the step off.

## 0.6.0 - 2026-12-27

- New skill `plan-review` with a read-only agent `plan-reviewer`: before any code is written, an agent
  that has not seen the planning conversation checks the plan against the request and the repository.
  Defects the code proves are fixed in the plan; everything else is put to the user in a one-screen
  brief at the top of the plan (goal, changes, decisions, unverified assumptions, what was fixed).
- `plan-feature` runs that review before it presents the plan, and quotes the original request in it.

## 0.5.0 - 2026-12-27

- **Removed** the `semantic-reviewer` agent. `dod` runs its semantic review with the built-in
  `/code-review` only; where that command is not available, the verdict says the step did not run.
  In a comparison on real pull requests on the same model, `/code-review` found more.
- `review.engine` is deprecated and ignored. Configs that set it stay valid.

## 0.4.0 - 2026-12-27

- New hook `dod-before-commit`, on by default: the first `git commit` of a code change that `dod` has
  not seen in this session is stopped, and Claude is told to run the gate. Repeating the commit goes
  through. Turn it off with `hooks.dodBeforeCommit: false`.
- The description of `dod` starts with when to run it, and the skill says its subagents are to be
  launched rather than replaced by reading the diff.

## 0.3.2 - 2026-12-26

- `dod` reads the built-in `/code-review` severities: Important blocks, Nit and Pre-existing do not.
  Before, a finding without a CONFIRMED label counted as blocking. The labels of `semantic-reviewer`
  work as before.
- `dod` and `code-reviewer` run `package.json` scripts with the repository's package manager.
- `pr-review` scripts take `paths.tempDir` from `frontend-harness.local.json` before the shared file.
- The example config's `$schema` points at this repository.
- `lint-fix` finds a linter config above the package, up to the repository root, and runs the linter
  from the config's directory. Before, packages of a monorepo with one root config were skipped.
- Commands detected from `package.json` use the repository's package manager (`packageManager`, else
  the lockfile) instead of always `npm run`.
- `no-ai-attribution` also denies `Claude-Session` trailers, links to claude.ai sessions, projects and
  shared pages, "Generated by" footers and trailers naming other AI tools. It now sees commits behind
  `VAR=x`, `command`, `(...)` or `&`, messages glued to `-m`, and `gh -R owner/repo pr create`.
- `block-env-edit` allows `.env.sample` and `.env.template` by default.

## 0.3.1 - 2026-12-26

- `lint-fix` only runs a linter installed in the project (its own or a parent `node_modules`, so
  hoisted workspace installs still work). Before, a global `eslint` reachable through `NODE_PATH`
  ran in projects that have none.
- Releases are versioned and tagged: `scripts/release.cjs` bumps `.claude-plugin/plugin.json` and
  `package.json`, commits `chore(release): vX.Y.Z` and creates an annotated tag; CI checks a pushed
  `v*` tag against both manifests and this changelog. Tags `v0.1.0` to `v0.3.0` mark earlier releases.
- Git hooks (`node scripts/dev-setup.cjs`): `commit-msg` requires `type(scope): subject`, `pre-push`
  runs the tests and blocks pushing `main` while a released version has no tag.
- CI on GitHub Actions: tests on Node 22, 24 and 26, gitleaks over the full history.
- README no longer states a version; the empty Credits section is gone. `CONTRIBUTING.md` added.

## 0.3.0 - 2026-11-21

- Agents `code-reviewer`, `design-qa` and `figma-implementer` now default to `model: sonnet`
  instead of `inherit`; `semantic-reviewer` stays on `inherit`. `dod` runs the `cleanup` angle and
  `pr-review deep` runs the conventions and test-coverage lenses on Sonnet.

## 0.2.0 - 2026-11-21

- `dod` no longer depends on the built-in `/code-review`: new agent `semantic-reviewer` (angles
  `correctness`, `robustness-security`, `cleanup`) runs when it is absent or when
  `review.engine` is `agent`. `review.effort` replaces `review.codeReviewEffort` (still read).
- New hook `verify-doc-claims` (off by default): recounts the figures in a doc's index tables after
  an edit; configured through `hooks.verifyDocClaims`.
- New skill `plan-feature`: ticket, design and code-pattern context to an approved plan.
- New skill `component-conventions` and `templates/conventions/` presets; `init` assembles
  `.claude/docs/component-conventions.md` from the detected dependencies.
- New config keys: `ticket.pattern`, `layers`, `paths.relatedRepos`, `paths.conventionsDoc`.

## 0.1.0 - 2026-11-20

First release.

- Agents: `code-reviewer`, `figma-implementer`, `design-qa`.
- Skills: `dod` (Definition-of-Done gate), `pr-review` (line-anchored review of someone else's PR),
  `init` (project setup).
- Hooks: `block-env-edit`, `lint-fix`, `no-ai-attribution` (off by default).
- Optional project config: `.claude/frontend-harness.json` and `.local.json`, with a JSON schema.
- Templates: `CLAUDE.md`, rules, subagent-delegation and known-issues docs.
