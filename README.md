# frontend-harness

A [Claude Code](https://claude.com/claude-code) plugin for JavaScript/TypeScript frontend projects:
a pre-commit review gate, a review of plans before any code is written, Figma implementation and QA
agents, and a few safety hooks. It is stack-neutral —
project specifics (commands, dev server URL, design token locations) come from your `package.json`
and an optional config file.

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

Recommended: [`context7`](https://github.com/anthropics/claude-plugins-official/tree/main/external_plugins/context7)
from the official marketplace, so that the project docs take current library specs:

```text
/plugin install context7@claude-plugins-official
```

It is optional: without it the official documentation of each library is used instead. Anonymous use is rate limited;
sign in with a free account through `/mcp` for more. `init` checks for it.

## What's inside

| Piece | What it does |
| ----- | ------------ |
| `/frontend-harness:a11y-review` | Accessibility audit of the pages you name against WCAG 2.2 AA, in a real browser: automated and keyboard, contrast, zoom and form checks, each finding tied to a success criterion. Reports only. Needs the `chrome-devtools-mcp` plugin. |
| `/frontend-harness:dod` | Definition-of-Done gate on a diff, at a short or full level chosen by risk: `code-reviewer`, a browser check of changed UI (`ui-check`, plus `design-qa` if the change came from Figma), a semantic review by the built-in `/code-review`, a comparison of the finished work with its plan and session log, then a checklist — lint, build, tests, commit scoping — and one verdict. Reports only. |
| `/frontend-harness:plan-feature` | Gathers the ticket, design, related-repo contracts and existing patterns and drafts a plan, has it reviewed by `plan-review`, and presents it for approval through Plan Mode. Planning only. |
| `/frontend-harness:plan-review` | Reviews a plan before any code is written. `plan-reviewer` checks it against your request and the code, proven defects are fixed in the plan, and a one-screen brief on top shows what will change, what you need to decide and what is assumed. |
| `project-docs` (skill) | Keeps `docs/PRODUCT.md`, `docs/DESIGN.md` and `docs/SECURITY.md`: creates them, updates them with the work, and reads them. Every skill and agent above checks work against them. |
| `/frontend-harness:fix-bug` | Fixes a bug from evidence: one command that fails on it before any theory, the cause stated with `file:line`, a stop after three wrong hypotheses, and a regression test. |
| `/frontend-harness:init` | Sets the project up (see above). |
| `frontend-harness:code-reviewer` | Read-only agent: runs your linters and typecheck in check-only mode, checks conventions, then hunts for defects that pass CI (access gates, cache and session lifecycle, fail-open defaults, forms with no persistence path, weak tests). |
| `frontend-harness:plan-reviewer` | Read-only agent behind `plan-review`: starts without the planning conversation and returns proven defects, decisions for the user and the status of each assumption. |
| `frontend-harness:session-reviewer` | Read-only agent behind step 6 of `dod`: compares the approved plan with the diff and a digest of the local session log, and returns private data copied into the diff, departures you did not agree to, unfinished steps, assumptions and claims without evidence. |
| `frontend-harness:figma-implementer` | Builds a component from a Figma frame using your design tokens and component library. Needs the `figma` plugin. |
| `frontend-harness:ui-check` | Opens the changed screen in a browser: console and network errors, narrow screen, accessibility (WCAG 2.2 AA), and at the full level keyboard and the loading, empty and error states. No design needed. Needs the `chrome-devtools-mcp` plugin. |
| `frontend-harness:design-qa` | Compares the rendered component to the frame with measurements. Needs the `figma` and `chrome-devtools-mcp` plugins. |

### Project docs

| File | Holds |
| ---- | ----- |
| `docs/PRODUCT.md` | what and why, users, settled trade-offs, non-goals |
| `docs/DESIGN.md` | interface and architecture rules, stack rules, design decisions |
| `docs/SECURITY.md` | data, access, input, secrets, accepted risks |

`init` creates them: in a new project with best practices for its stack, in an existing one from the code, and in both
with your answers to a few questions. From then on they are updated in the same change as the work:
plans list the doc changes, the reviewers check the diff against them, and `dod` blocks a change that breaks a security
rule or leaves a doc false. A push that changes only docs is not held by the hook. Move them with `paths.productDoc`, `designDoc` and `securityDoc`. GitHub shows
`docs/SECURITY.md` as the repository's security policy unless there is one at the root or in `.github/`.

Coming from 0.11 or earlier: run `/frontend-harness:init` to move `.claude/docs/component-conventions.md` into
`docs/DESIGN.md`.

### Levels of the gate

`dod` runs `skills/dod/scripts/dod-level.cjs`, which reads the diff. `short` is the code reviewer, the browser check of changed UI, lint, build and tests. `full` adds the semantic review, the session review, the security reminder and the rest of the checklist.

A diff is `short` when it changes at most 50 lines in at most 4 code files (tests not counted) and touches none of: forms, caching, authentication or permissions, browser storage, raw HTML, an API client or middleware, payments, `SECURITY.md`, dependencies, build or CI config, a switched-off or deleted test. `review.level` fixes the level, `review.fullPaths` adds paths that always need `full`, and "short dod" or "full dod" in your message decides for one run.

### Hooks

| Hook | Default | Effect |
| ---- | ------- | ------ |
| `block-env-edit` | on | Denies Edit/Write on real `.env` files (not `.env.example`, `.env.sample` or `.env.template`). Bash redirects such as `echo x > .env` are **not** covered. |
| `lint-fix` | on | After an edit, runs `eslint --fix` (JS/TS) or `stylelint --fix` (CSS/SCSS) using the project's own installed linter and the nearest config, up to the repository root. Silent when there is no `package.json`, no linter config, or no linter installed. |
| `dod-before-push` | on | Holds `git push` and `gh pr create`, not commits: code cannot leave the machine until `dod` has run and recorded its verdict (`dod-verdict.cjs`, "Ready to commit" or "Fix suggested but not blocking"). Reviewed code can be committed and split freely; code the verdict did not see needs a new one. To skip it, order it yourself in a short sentence ("push without dod"). Ignores dry runs, deletions, tags, docs or data only, `gh pr merge`, and projects without a `package.json`; a PR opened through `gh api` is not checked, though the push before it is. If the session log can't be read, a push with no verdict is only stopped once. Turn it off with `hooks.dodBeforePush` (the old key `dodBeforeCommit` still works). |
| `project-docs` | on | At session start, names the project docs that exist and the missing ones. Paths only. Silent without `package.json`, or with neither a harness config, any of the docs nor an older conventions doc. |
| `verify-doc-claims` | **off** | Recounts figures a doc states about itself (open entries in an index table) after an edit to the doc or a file it counts, and exits 2 if one is stale. Counts only; configure the rows in `hooks.verifyDocClaims`. |
| `no-ai-attribution` | **off** | Denies `git commit`, `gh pr create` and similar when the text carries a `Co-Authored-By` trailer naming an AI, a "Generated with" or "Generated by" Claude Code footer, a `Claude-Session` trailer, a link to a claude.ai session, project or shared page, or the robot emoji. Enable it with `hooks.noAiAttribution`. |

## Configuration

Everything is optional. Layers, lowest to highest priority: built-in defaults → commands detected
from `package.json` scripts, run with the package manager the repository uses → `.claude/frontend-harness.json` (commit it) →
`.claude/frontend-harness.local.json` (personal; gitignore it) → `FRONTEND_HARNESS_*` environment
variables.

```json
{
  "commands": { "lint": "npm run lint", "test": "npm run test", "testFile": "npm run test -- {path}" },
  "devServerUrl": "http://localhost:3000",
  "paths": { "tempDir": ".claude/temp", "knownIssues": ".claude/docs/known-issues.md" },
  "hooks": { "noAiAttribution": true, "lintFix": true, "blockEnvEdit": true },
  "review": { "effort": "high" }
}
```

[`config/frontend-harness.example.json`](config/frontend-harness.example.json) lists every key and
[`config/frontend-harness.schema.json`](config/frontend-harness.schema.json) documents them (point
`$schema` at it for editor completion). Environment variables: `FRONTEND_HARNESS_BLOCK_ENV_EDIT`,
`FRONTEND_HARNESS_NO_AI_ATTRIBUTION`, `FRONTEND_HARNESS_LINT_FIX`,
`FRONTEND_HARNESS_DOD_BEFORE_PUSH` (before 1.0: `FRONTEND_HARNESS_DOD_BEFORE_COMMIT`, still read), `FRONTEND_HARNESS_PROJECT_DOCS`, `FRONTEND_HARNESS_VERIFY_DOC_CLAIMS` (each `1`/`0`),
`FRONTEND_HARNESS_DEV_SERVER_URL`, `FRONTEND_HARNESS_TEMP_DIR`.

The session log stays on your machine apart from what the review agent reads, as any agent reads files.
`review.sessionReview: false` turns that step off.

Use **check-only** lint commands in `commands.lint`: the reviewer runs them, and a review must not
rewrite your files.

## Templates

`templates/` holds starting points that a plugin can't install for you; `init` copies them:

- `CLAUDE.md` — working rules, verification, write-ups, subagents and Figma sections, with
  `<!-- fill in -->` placeholders for project specifics;
- `REVIEW.md` — what counts as a defect in the project, copied to the root; `code-reviewer` and the built-in
  `/code-review` read it from the default branch;
- `rules/` — `temporary-code`, `doc-claims`, `tests` (path-scoped rules; adjust the `paths:` globs);
- `docs/PRODUCT.md`, `docs/DESIGN.md`, `docs/SECURITY.md` — the project docs, copied to `docs/`;
- `design/` — stack presets (React Hook Form + Zod, TanStack Query, Redux Toolkit, HeroUI, SCSS modules) added to
  `docs/DESIGN.md` for the libraries the project uses;
- `docs/subagent-delegation.md`, `docs/known-issues.md` — a findings queue the review steps
  reconcile when the file exists.

To review someone else's pull request, use `pr-review` from
[artemiusz-dev/skills](https://github.com/artemiusz-dev/skills); up to 0.7.x it shipped with this plugin.

## Recommended settings

Plugins can't ship permissions or attribution settings, so add these to the project's
`.claude/settings.json` if you want them.

If you enable `no-ai-attribution`, also stop Claude Code adding its own trailer:

```json
{ "attribution": { "commit": "", "pr": "" }, "includeCoAuthoredBy": false }
```

## Prerequisites

Node 18+ (hooks), `git`. For the Figma agents: the `figma` and
`chrome-devtools-mcp` plugins (`ui-check` needs only the second). The semantic review step of `dod` uses the built-in `/code-review`;
where it is not available, the verdict says that step did not run.

## Development

```bash
node scripts/dev-setup.cjs   # once per clone: enables the commit-msg and pre-push hooks
npm test
```

`npm test` runs every `*.test.cjs` under `hooks/`, `scripts/` and `skills/` (no dependencies). Also check the
manifests:

```bash
claude plugin validate . --strict
```

`evals/` holds cases for `claude plugin eval`, which needs a signed-in CLI and spends its usage limits:

```bash
claude plugin eval . --scaffold --ablation none --allow-tools Bash --max-cost-usd 10 --no-publish
```

Commit format and the release flow are in [CONTRIBUTING.md](CONTRIBUTING.md).

## Credits

The method behind `fix-bug` comes from [waza](https://github.com/tw93/waza) and [mattpocock/skills](https://github.com/mattpocock/skills), both MIT. See [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
