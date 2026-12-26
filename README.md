# frontend-harness

A [Claude Code](https://claude.com/claude-code) plugin for JavaScript/TypeScript frontend projects:
a pre-commit review gate, a reviewer for other people's pull requests, Figma implementation and QA
agents, and a few safety hooks. It is stack-neutral — project specifics (commands, dev server URL,
design token locations) come from your `package.json` and an optional config file.

Claude Code only. Current version and changes: [CHANGELOG.md](CHANGELOG.md).

## Install

From a local checkout, as a plugin directory (good for trying it):

```bash
claude --plugin-dir /path/to/frontend-harness
```

Or through the bundled marketplace:

```text
/plugin marketplace add /path/to/frontend-harness
/plugin install frontend-harness@frontend-harness
```

Then, in a project:

```text
/frontend-harness:init
```

`init` detects your stack, writes `.claude/frontend-harness.json`, and copies the templates without
overwriting anything. `/frontend-harness:init --check` only reports.

Enable the plugin per project (project-scope settings) rather than globally if you don't want the
hooks to run everywhere.

## What's inside

| Piece | What it does |
| ----- | ------------ |
| `/frontend-harness:dod` | Definition-of-Done gate on a diff: `code-reviewer`, `design-qa` (if the change came from Figma), a semantic review (`semantic-reviewer`, or the built-in `/code-review` when present), then a checklist — lint, build, tests, browser check, role check, commit scoping — and one verdict. Reports only. |
| `/frontend-harness:pr-review` | Reviews someone else's open GitHub PR and posts line-anchored inline comments plus an overview. Scripts validate every anchor against the real diff; nothing is posted without confirmation. Needs `gh` (authenticated) and Python 3. |
| `/frontend-harness:plan-feature` | Gathers the ticket, design, related-repo contracts and existing patterns and drafts a plan for approval through Plan Mode. Planning only. |
| `component-conventions` (skill) | Stack-neutral component principles plus the project's own rules from `.claude/docs/component-conventions.md`, which `init` generates for the detected libraries. |
| `/frontend-harness:init` | Sets the project up (see above). |
| `frontend-harness:code-reviewer` | Read-only agent: runs your linters and typecheck in check-only mode, checks conventions, then hunts for defects that pass CI (access gates, cache and session lifecycle, fail-open defaults, forms with no persistence path, weak tests). |
| `frontend-harness:semantic-reviewer` | Read-only agent that reads a diff for one angle (`correctness`, `robustness-security`, `cleanup`); every finding has a failure scenario and a CONFIRMED or PLAUSIBLE label. Used by `dod` step 5; needs no other plugin. |
| `frontend-harness:figma-implementer` | Builds a component from a Figma frame using your design tokens and component library. Needs the `figma` plugin. |
| `frontend-harness:design-qa` | Compares the rendered component to the frame with measurements. Needs the `figma` and `chrome-devtools-mcp` plugins. |

### Hooks

| Hook | Default | Effect |
| ---- | ------- | ------ |
| `block-env-edit` | on | Denies Edit/Write on real `.env` files (not `.env.example`). Bash redirects such as `echo x > .env` are **not** covered. |
| `lint-fix` | on | After an edit, runs `eslint --fix` (JS/TS) or `stylelint --fix` (CSS/SCSS) using the project's own installed linter. Silent when there is no `package.json`, no linter config, or no linter installed. |
| `verify-doc-claims` | **off** | Recounts figures a doc states about itself (open entries in an index table) after an edit to the doc or a file it counts, and exits 2 if one is stale. Counts only; configure the rows in `hooks.verifyDocClaims`. |
| `no-ai-attribution` | **off** | Denies `git commit`, `gh pr create` and similar when the text carries a `Co-Authored-By` trailer naming an AI, a "Generated with" footer or the robot emoji. Enable it with `hooks.noAiAttribution`. |

## Configuration

Everything is optional. Layers, lowest to highest priority: built-in defaults → commands detected
from `package.json` scripts → `.claude/frontend-harness.json` (commit it) →
`.claude/frontend-harness.local.json` (personal; gitignore it) → `FRONTEND_HARNESS_*` environment
variables.

```json
{
  "commands": { "lint": "npm run lint", "test": "npm run test", "testFile": "npm run test -- {path}" },
  "devServerUrl": "http://localhost:3000",
  "paths": { "tempDir": ".claude/temp", "knownIssues": ".claude/docs/known-issues.md" },
  "hooks": { "noAiAttribution": true, "lintFix": true, "blockEnvEdit": true },
  "review": { "engine": "auto", "effort": "high" }
}
```

[`config/frontend-harness.example.json`](config/frontend-harness.example.json) lists every key and
[`config/frontend-harness.schema.json`](config/frontend-harness.schema.json) documents them (point
`$schema` at it for editor completion). Environment variables: `FRONTEND_HARNESS_BLOCK_ENV_EDIT`,
`FRONTEND_HARNESS_NO_AI_ATTRIBUTION`, `FRONTEND_HARNESS_LINT_FIX`, `FRONTEND_HARNESS_VERIFY_DOC_CLAIMS` (each `1`/`0`),
`FRONTEND_HARNESS_DEV_SERVER_URL`, `FRONTEND_HARNESS_TEMP_DIR`.

Use **check-only** lint commands in `commands.lint`: the reviewer runs them, and a review must not
rewrite your files.

## Templates

`templates/` holds starting points that a plugin can't install for you; `init` copies them:

- `CLAUDE.md` — working rules, verification, write-ups, subagents and Figma sections, with
  `<!-- fill in -->` placeholders for project specifics;
- `rules/` — `temporary-code`, `doc-claims`, `tests` (path-scoped rules; adjust the `paths:` globs);
- `docs/subagent-delegation.md`, `docs/known-issues.md` — a findings queue the review steps
  reconcile when the file exists;
- `conventions/` — presets (React Hook Form + Zod, TanStack Query, Redux Toolkit, HeroUI, SCSS
  modules) that `init` assembles into `.claude/docs/component-conventions.md` for the libraries it
  finds.

## Recommended settings

Plugins can't ship permissions or attribution settings, so add these to the project's
`.claude/settings.json` if you want them. To let the PR-review read-only scripts run without a prompt
(leave `post_review.py` off the list so posting always asks):

```json
{
  "permissions": {
    "allow": [
      "Bash(python3 */skills/pr-review/scripts/fetch_pr.py *)",
      "Bash(python3 */skills/pr-review/scripts/check_comments.py *)",
      "Bash(python3 */skills/pr-review/scripts/diff_anchors.py *)"
    ]
  }
}
```

If you enable `no-ai-attribution`, also stop Claude Code adding its own trailer:

```json
{ "attribution": { "commit": "", "pr": "" }, "includeCoAuthoredBy": false }
```

## Prerequisites

Node 18+ (hooks), `git`. For `pr-review`: `gh` and Python 3. For the Figma agents: the `figma` and
`chrome-devtools-mcp` plugins. The built-in `/code-review` is optional: `dod` uses it when present (`review.engine: auto`)
and otherwise runs the plugin's own `semantic-reviewer`.

## Development

```bash
node scripts/dev-setup.cjs   # once per clone: enables the commit-msg and pre-push hooks
npm test
```

`npm test` runs every `*.test.cjs` under `hooks/` and `scripts/` (no dependencies). `python3 -m unittest
discover -s skills/pr-review/scripts -p 'test_*.py'` tests the PR-review scripts. `python3
skills/pr-review/scripts/diff_anchors.py <files.json>` self-tests the anchor logic against saved fixtures.
Commit format and the release flow are in [CONTRIBUTING.md](CONTRIBUTING.md).
