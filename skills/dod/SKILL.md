---
name: dod
description: Use BEFORE `git push` or `gh pr create`, when it hasn't run on the code about to leave the machine, and whenever the user asks whether a change is ready to commit, push or merge. A plain commit does not need it. Definition-of-Done gate on a diff — picks a short or a full level by the risk of the diff, runs the `frontend-harness:code-reviewer` agent, a browser check of changed UI (`frontend-harness:ui-check`, or `frontend-harness:design-qa` for Figma-sourced components), a semantic review (the built-in `/code-review`), a comparison of the finished work with its plan and session log, and a verification checklist (lint, build, tests, commit scoping), and gives one verdict.
---

# Definition of Done

Reports only; it fixes nothing itself, pushes nothing and opens no PR.

Running this skill is the request for its subagents, including when it started on its own or a hook asked for it. Launch `frontend-harness:code-reviewer` however small the diff, and everything else the level calls for; reading the code yourself does not replace them. If an agent or command can't be started, the verdict says which one did not run.

## Setup

Read `.claude/frontend-harness.json` and `.claude/frontend-harness.local.json` if they exist, and the project's `CLAUDE.md`. They give the commands to run (`commands.lint`, `typecheck`, `build`, `test`), the dev server URL, the findings-queue path (`paths.knownIssues`), `review.level` (`auto`, `short`, `full`; default `auto`), `review.effort` (`low`, `medium`, `high`; default `high`; the older name `review.codeReviewEffort` is read as a fallback), `review.sessionReview` (default `true`) and `review.roleCheck`. The project docs are `docs/PRODUCT.md`, `docs/DESIGN.md` and `docs/SECURITY.md` (`paths.productDoc`, `designDoc`, `securityDoc`). Anything not configured comes from the `scripts` in `package.json`, run with the repository's own package manager (its `packageManager` field, else its lockfile); if a command can't be found, ask rather than skipping it.

## Scope

With no commits on the branch yet, the scope is the uncommitted working diff: `git status --short`, `git diff --name-only HEAD`.

Once the branch carries commits, or a push or PR creation was requested (including a self-invoked run), the scope is the branch's full diff against its merge base with the parent branch (usually `main`): `git diff --name-only <base>...HEAD` plus any uncommitted changes. Fix commits made in response to earlier review findings are part of that scope, because an unreviewed fix commit is how an incomplete fix ships. Ask the user only when the base is ambiguous, e.g. a stacked branch whose parent isn't obvious.

## Level

Let the script choose, in the repository under review: `node "${CLAUDE_SKILL_DIR}/scripts/dod-level.cjs"`, with `--base <base>` when the scope is the branch. It prints the level, why, and whether the diff changes UI. Forms, caching, access checks, storage, dependencies, build config, switched-off tests and anything beyond a small diff mean `full`.

| Step | `short` | `full` |
| ---- | ------- | ------ |
| 1-2. Code reviewer and its loop | yes | yes |
| 3. Browser check, if the diff changes UI | yes, at level short | yes |
| 4. Security reminder | - | if it applies |
| 5. Semantic review | - | yes |
| 6. Session review | - | yes |
| 7. Checklist | lint, build, tests, accessibility of changed UI, commit scoping, AI attribution, private data, project docs | all of it |
| 8. Verdict | yes | yes |

- Raise `short` to `full` when you know of a risk the script can't see: the change alters who can do what, what is stored or sent, or a contract other code relies on. Say why in the verdict.
- Never lower `full` yourself, however simple the diff looks. Only the user can ("short dod"), or `review.level`; the script then still names the risks, so repeat them in the verdict.
- The user asks for a full gate: `full`.
- If a fix in step 2's loop makes the diff bigger or riskier, run the script again. The level can only go up.
- Script fails or `level` is missing: `full`.

## Steps

At level `short` do only the steps marked for it above.

1. **Run `frontend-harness:code-reviewer`** against the changed-file scope, telling it to skip the typecheck because step 7 runs the build. If the diff removes or relaxes a rule in the security doc, first ask the user whether they approve that change, and tell the reviewer the answer. Treat its verdict as authoritative for the linters on the changed files — don't re-run them yourself in parallel.
2. **Blocking rule, with a re-review loop.** If it returns "Fix required" (any lint or typecheck error, or a High-severity convention finding), stop here. Report the findings and hold the remaining steps, push and PR creation until they're fixed and re-reviewed: after the fixes land, run the reviewer again scoped to the fix diff — a fix that adds new behaviour is a new change. When you fix a finding, fix every instance of the same mistake in the diff, not only the line named. On a re-run, give the reviewer the findings already settled, so it doesn't raise them again; it starts fresh each time and can't know them. **Three rounds at most:** if the third review still returns "Fix required", stop fixing, give the verdict "Fix required" with what remains, and ask the user whether to change the approach, fix on, or push as it is. To push as it is they type "push without dod" themselves: an answer to a question doesn't lift the push hook, and the recorded verdict stays "Fix required". A loop that keeps finding things usually means the approach is wrong. A failure in step 7's lint, build or tests is a "Fix required" too, and its fix goes through the same loop; since the reviewer skips the typecheck, re-run the build on each fix diff.
3. **Browser check**, when the script says `ui: yes`, or it says `no` or `unknown` and you see that the diff changes what is rendered (a theme file, a hook that drives a screen).
   - **Is there a Figma design? Ask, don't infer.** Nothing in the diff reliably links a component to a Figma frame. Look in this conversation for a Figma reference; if it is still unclear at level `full`, ask the user: "did any of these changes implement a Figma design?" If yes, run `frontend-harness:design-qa` against the built component(s) and fold its recommendation (Ship as-is / Fix high-severity / Needs rework) into the verdict.
   - Run `frontend-harness:ui-check` with the diff scope and the level, with a design or without one, and tell it whether the dev server's backend is a local or test one if you know. Never run it at the same time as `design-qa`: they drive one browser, so `design-qa` goes first and `ui-check` after it has finished. `design-qa` compares with the frame, `ui-check` looks at the console, keyboard, narrow screens, accessibility and the loading and error states. Accessibility is a gate item of its own: `ui-check` tests the changed part against WCAG 2.2 AA at both levels (the `a11y-review` checks), and a failure the diff introduces is High. Its High findings block, after you have re-read the cited lines, and go through step 2's loop. The others are "Fix suggested".
   - If it could not check (no browser tools, no dev server, expired login), the verdict says which part is unchecked and why, and gives the user the two or three things to look at by hand. This alone does not block.
4. **Security reminder, not auto-run.** If the diff touches authentication or session handling, API client interceptors, or anything crossing a trust boundary, remind the user that a dedicated security review exists (for example the `security-review` skill, if installed) for a deeper pass. Suggest only; don't invoke it.
5. **Semantic review** — the built-in `/code-review`. Invoke it via the `Skill` tool by the bare name `code-review` at the effort from config (`high` maps to `high`, `medium` to `medium`, `low` to `low`), against the same scope, with `--include-pre-existing` (leave that one out on Claude Code older than 2.1.339, which would read it as the target) and **without** `--fix` or `--comment`. It can run in the background: wait for its findings before the verdict. Without `--include-pre-existing`, Claude Code 2.1.339 and later hides old bugs next to the change on recent models. Nits stay hidden unless they are about security or break the project's `REVIEW.md`. The two other flags are left out because applying findings mid-gate would invalidate the verification numbers below, and posting needs a PR that may not exist yet. If the command isn't available in this session, the verdict says the semantic review did not run; the step never silently disappears.

   Split its output in the verdict by severity:

   | Blocking | Fix suggested but not blocking |
   | -------- | ------------------------------ |
   | Important | Nit, Pre-existing |

   - Blocking has the same bar as a High-severity reviewer finding: re-read the cited lines, then send it back through step 2's loop.
   - A built-in finding with no severity label: re-read the cited lines and decide yourself. It blocks only if it is a real bug that this diff adds or makes worse.
   - A Pre-existing finding about security doesn't block, but name it to the user separately instead of leaving it in the list.
   - Non-blocking findings never gate a commit alone. Applying them is not part of this gate: if the user wants them, the caller applies them and that diff goes through step 2's loop — not a second full semantic review.

   This complements step 1: `frontend-harness:code-reviewer` runs the project's linters and checks its conventions, the semantic review brings generic angles.
6. **Session review — did the work follow the plan?** The diff shows what was built; the session log shows what was agreed, assumed and claimed on the way. Run it once, when the planned work is finished: a push or PR was requested, or every step of the plan is done. For a commit in the middle of a plan, or when `review.sessionReview` is `false`, skip it and say so in the verdict.
   1. Build the digest: `node "${CLAUDE_SKILL_DIR}/scripts/session_digest.cjs" --session "${CLAUDE_SESSION_ID}"`, adding `--branch <branch>` unless the work is on the default branch. It prints the paths of `digest.md` and of every version of the plan in the log, with how each came about. The files are private, in the system's temp directory: never copy them into the repository, a commit or a PR.
   2. Pick the plan: the file under `<paths.tempDir>/plans/` that matches the ticket or branch, else the versions the script found, else a plan the user agreed to in this conversation. Pass all versions that are about this diff; the agent settles which one holds. With no plan, skip the step and say "no plan to compare with".
   3. Launch `frontend-harness:session-reviewer` with the paths of the plan versions, the digest and the script, and the diff scope. Pass no summary of your own: you did the work being reviewed.
   4. Open the cited lines of every finding and drop what they don't support. A finding about what a file says is checked in that file, not only in the log. You remember the session, but your memory is not evidence against a citation; a line in the log is.

   If the script exits with an error, the verdict says that the session review did not run and why. Delete the digest's directory when the verdict is written.

   **Private data in the diff is Blocking**, at either level (at `short` you look for it yourself while reading the diff): say where it is and what kind, not the value, and hold the commit, push and PR. If it was already pushed, tell the user that at the top of the verdict.

   Nothing else here blocks a commit on its own. In the verdict, under **Compared with the plan**, one line each and in the user's terms:
   - *Not agreed*: each departure as a question, keep or remove, with the reason the log gives. Don't remove anything yourself.
   - *Not done*: planned or requested, and missing.
   - *Assumed*: unverified or refuted assumptions the result depends on. A refuted one that makes the code wrong is a defect: treat it as Blocking in step 5's sense.
   - *Claimed without evidence*: run the check now, in step 7, instead of reporting the claim, if it can be run.
   - *Left behind*: side effects outside the diff that the user may want undone.
   - Agreed departures and what the user was already told get one line together.
7. **Verification checklist** — confirm each item from a real run rather than asserting it. For the principle behind this, `superpowers:verification-before-completion` says it well, if that plugin is installed; it is not required.
   - Lint passes with 0 warnings, using the configured command.
   - Build passes, if the project has one (it usually includes the typecheck).
   - Tests pass — the whole suite, not only the files near the change. New files of a kind the project requires tests for have a colocated test; a missing one blocks the commit.
   - UI-affecting changes were checked in a real browser by step 3 or by the user, not just compiled.
   - **Accessibility**, if the diff changes UI: no WCAG 2.2 AA failure introduced by it. The verdict has a line `Accessibility: pass`, `problems` or `not checked`, the last with the reason.
   - **Role check**, if the diff touches permissions or roles: the minimum and maximum role are the extremes, and gating defects tend to live between them, so also check an intermediate role whose grants differ across the gates the diff touches (`review.roleCheck` if configured). If the diff touches authentication or query caching (`enabled:`, `staleTime`, new keys), include a sign-out → sign-in in the same tab — a disabled query withholds the request but not the cached answer.
   - **Verification numbers are fresh.** The lint and test figures quoted in a PR body come from a run on the final tree state, not from a mid-session run a few commits back.
   - **Project docs.** Check the diff against the three docs. Breaking a rule in the security doc (even where older code does the same), or leaving a doc sentence false, is Blocking: the doc or the code changes. A removed or relaxed security rule is Blocking until the user says yes to that change in words; name it in the verdict. A product, design or security decision the diff takes and no doc records is "Fix suggested": give the sentence to add and the doc. A missing doc is one line in the verdict, with the offer to create it (`frontend-harness:project-docs`); it does not block.
   - **Findings queue**, if `paths.knownIssues` points at an existing file: a finding the diff fixes was moved out of the queue in the same change, and a finding review deferred (including cleanup findings nobody is fixing now) was added to it. Skip this item when the project has no such file.
   - **Private data** (personal data, credentials) in the diff is Blocking: say where it is and what kind, not the value.
   - **AI attribution**, if the project forbids it (its `CLAUDE.md`, or `hooks.noAiAttribution` in the harness config): none in the diff or in any drafted commit message.
   - **Commit scoping** — if the uncommitted diff mixes unrelated concerns, flag it and suggest splitting before committing, rather than reviewing a mixed diff as one unit.
8. **Consolidated verdict.** First record it, **before** any `git push` or `gh pr create`, even when the plan or the user already asked for the push: `node "${CLAUDE_SKILL_DIR}/scripts/dod-verdict.cjs" "<verdict>"`, as a command of its own, run in the repository (or worktree) that will be pushed, with one of the three values below in English. The `dod-before-push` hook holds a push or PR until it sees this command, and again if it carries code changed after it; record it each time the gate ends, **Fix required** included. Then give the verdict in your final reply, with the line `DoD verdict: <verdict>` as recorded, a line `Level: short` or `Level: full` with the script's reason (at `short` add that the semantic and session reviews were not run), and the **Compared with the plan** section if step 6 ran. Roll up the reviewer, `ui-check` and `design-qa` (if run), the semantic review, the session review and the checklist into one top-line verdict: **Ready to commit / Fix required / Fix suggested but not blocking.** Don't just concatenate the sub-reports. Findings that are product decisions rather than defects (fail-open vs fail-closed, a deliberate compromise, behaviour the spec doesn't settle) go to the user via `AskUserQuestion` — neither silently passed nor silently "fixed". If the gate itself cannot run (broken environment, missing tooling), say so and ask the user before any push, since the diff is unverified.

## Non-goals

- Doesn't fix anything itself, which is why step 5 runs the built-in `/code-review` without `--fix`.
- Doesn't invoke a post-PR review command; that is the user's own step after the PR exists.
- Doesn't push or open a PR.
