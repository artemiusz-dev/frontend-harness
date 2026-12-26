# Changelog

## 0.3.2 - 2026-12-26

- `dod` reads the built-in `/code-review` severities: Important blocks, Nit and Pre-existing do not.
  Before, a finding without a CONFIRMED label counted as blocking. The labels of `semantic-reviewer`
  work as before.
- `dod` and `code-reviewer` run `package.json` scripts with the repository's package manager.
- `pr-review` scripts take `paths.tempDir` from `frontend-harness.local.json` before the shared file.
- The example config's `$schema` points at this repository.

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
