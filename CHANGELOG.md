# Changelog

## 0.3.0

- Agents `code-reviewer`, `design-qa` and `figma-implementer` now default to `model: sonnet`
  instead of `inherit`; `semantic-reviewer` stays on `inherit`. `dod` runs the `cleanup` angle and
  `pr-review deep` runs the conventions and test-coverage lenses on Sonnet.

## 0.2.0

- `dod` no longer depends on the built-in `/code-review`: new agent `semantic-reviewer` (angles
  `correctness`, `robustness-security`, `cleanup`) runs when it is absent or when
  `review.engine` is `agent`. `review.effort` replaces `review.codeReviewEffort` (still read).
- New hook `verify-doc-claims` (off by default): recounts the figures in a doc's index tables after
  an edit; configured through `hooks.verifyDocClaims`.
- New skill `plan-feature`: ticket, design and code-pattern context to an approved plan.
- New skill `component-conventions` and `templates/conventions/` presets; `init` assembles
  `.claude/docs/component-conventions.md` from the detected dependencies.
- New config keys: `ticket.pattern`, `layers`, `paths.relatedRepos`, `paths.conventionsDoc`.

## 0.1.0

First release.

- Agents: `code-reviewer`, `figma-implementer`, `design-qa`.
- Skills: `dod` (Definition-of-Done gate), `pr-review` (line-anchored review of someone else's PR),
  `init` (project setup).
- Hooks: `block-env-edit`, `lint-fix`, `no-ai-attribution` (off by default).
- Optional project config: `.claude/frontend-harness.json` and `.local.json`, with a JSON schema.
- Templates: `CLAUDE.md`, rules, subagent-delegation and known-issues docs.
