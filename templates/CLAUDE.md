# CLAUDE.md

<!-- fill in: one or two lines on what this project is (stack, purpose) and its quality bar. -->

## Commands

<!-- fill in: the commands an agent needs, e.g.
npm run start       # dev server
npm run lint        # linter, zero warnings
npm run build       # typecheck + build
npm run test        # test suite
The review gate (`/frontend-harness:dod`) reads these from `.claude/frontend-harness.json`, or from
the scripts in package.json when that file doesn't set them. -->

## Working rules

- **Surgical changes.** Touch only what the task requires: no drive-by refactors, reformatting or
  comment edits; match the surrounding style; remove only the imports and variables your change
  made unused.
- **No AI attribution** anywhere — code, comments, commit messages, PR bodies, review comments: no
  "Generated with" footers, no `Co-Authored-By` trailer naming an AI. <!-- fill in or delete: this
  rule is enforced by the `no-ai-attribution` hook only when `hooks.noAiAttribution` is true in
  `.claude/frontend-harness.json`. -->
- Placeholder or mock data in runtime paths is tech debt: each instance carries a marker comment
  per `.claude/rules/temporary-code.md`.
- Working files — scratch notes, one-off scripts, analysis output, plans — go in `.claude/temp/`
  (gitignored), grouped by topic.
- <!-- fill in: language of repo prose (docs, comments, commits), naming rules, other house rules. -->

## Project docs

`docs/PRODUCT.md`, `docs/DESIGN.md` and `docs/SECURITY.md` hold what we decided. Read the ones a task touches
before planning or writing code. Update them in the same change when a decision is made or a sentence in them stops
being true.

## Verification

A multi-file change, an unfamiliar area or an uncertain approach goes through plan mode first; a
typo or one-line fix doesn't.

- While iterating, run the narrow check: the tests of the file you touched, and the typecheck.
  <!-- fill in: the exact commands, and any quirk (how the test path filter behaves, how long the
  typecheck takes). -->
- Before a commit, lint, build and the full test suite all pass. Don't run the full suite
  concurrently with a build or another full run.
- Give test, build, install and network commands an explicit timeout; put long work in the
  background.
- UI meets WCAG 2.2 AA. A plan that changes UI says how (names, keyboard, focus, announced errors
  and status), and `/frontend-harness:dod` checks it.
- UI changes are checked in a real browser (the dev server, or `chrome-devtools-mcp`); unit tests in
  a simulated DOM don't show whether it renders correctly.
- A request to push or open a PR first runs `/frontend-harness:dod` on the branch's full diff,
  unless it already ran on the current HEAD. Fix blocking findings, take product decisions to the
  user with `AskUserQuestion`, and push only on a clean or explicitly accepted verdict. If the gate
  can't run, ask instead of pushing.

## Write-ups

Write the overview, not the investigation.

- **PR description**: one or two sentences on what changed and why, short bullets only for what the
  diff doesn't show, one line on how it was verified. No headings or tables; about 1,200 characters
  at most.
- **PR and review comments**: lead with the answer; don't recap the thread.
- **Commit messages**: conventional `type: subject`; body 2–4 lines, only for the _why_.
- **Code comments**: the non-obvious _why_, never a restatement of the code.

A real finding you don't fix (out of scope, deferred review item, latent bug, external blocker) goes
into the findings queue in the same change, following its "Maintaining this file" section; when you
fix a listed one, move it out in the same commit. Record it and move on — writing it down is not a
reason to widen scope. <!-- fill in or delete: the queue is `.claude/docs/known-issues.md` (or the
path in `paths.knownIssues`); copy `templates/docs/known-issues.md` to create it. -->

## Architecture

<!-- fill in: folder layout, where server data / client state / routing live, the API-layer rules,
path aliases, environment setup. Keep to what an agent can't infer from the code. -->

## Reference docs (`.claude/docs/`)

Read the relevant one before working in its area, and update it in the same change when your work
supersedes it. Spot-check a doc against its cited sources before relying on it.

- `subagent-delegation.md` — when to delegate and how to write the prompt.
- <!-- fill in: one line per project doc (testing patterns, form patterns, domain rules, …). -->

## Subagents

Delegate work whose output is a conclusion rather than a file: broad sweeps across many folders,
reads of a second codebase, review before a push (`/frontend-harness:dod`, which runs
`frontend-harness:code-reviewer`), design-sourced UI. Do lookups in a file you can name, the
verification loop and the edit itself yourself, and don't spawn subagents to re-check your own work
— `/frontend-harness:dod` is the gate. Send independent agents in one message; never run two editing
agents over overlapping paths. Details: `.claude/docs/subagent-delegation.md`.

## Figma

- A Figma link in the request is binding: the UI is built from its frames. Reading a frame means
  `get_design_context` and `get_screenshot` on it — `get_metadata` gives the layer tree, not the
  design.
- **If the frames can't be read, say so in the first line of the reply and stop the UI work.** Don't
  build a placeholder layout. Logic and contract work can proceed as a separate step, stated as
  having no presentation yet.
- Figma-sourced UI goes through `frontend-harness:figma-implementer`, then
  `frontend-harness:design-qa`. If they don't get their Figma tools, that is the same stop.
- Resolve discrepancies (design vs code, design vs project conventions, unclear control semantics)
  with the user via `AskUserQuestion`, and record the answer in `docs/DESIGN.md`.
- In the report, keep "behaviour verified" separate from "design matched against frames", and list
  each frame with what was implemented from it; name any frame not implemented.
