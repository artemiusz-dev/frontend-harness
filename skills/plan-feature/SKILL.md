---
name: plan-feature
description: Gathers context for a feature or ticket — the ticket, designs, related repositories and the existing code patterns — and drafts an implementation plan for approval. Planning only, no code written. Run as `/frontend-harness:plan-feature PROJ-123`, `... #123` (a GitHub issue), `... PROJ-123 https://figma.com/...`, `... some free-text description`, or with no arguments to detect the ticket from the current branch name. Works best while Plan Mode is active.
disable-model-invocation: true
---

# Plan feature

Planning only. This skill never writes application code; it produces an approved plan. Implementation is a separate step, followed by `/frontend-harness:dod`.

## Setup

Read `.claude/frontend-harness.json` and `.claude/frontend-harness.local.json` if they exist, and the project's `CLAUDE.md`. Relevant keys, all optional:

- `ticket.pattern` — regular expression for a ticket key (default `[A-Z]+-\d+`);
- `paths.relatedRepos` — sibling repositories to read for contracts, e.g. a backend (read-only);
- `layers` — the project's layers in build order, e.g. `["schemas/types", "api", "hooks", "components", "routes"]`; without it, infer the layers from the existing code;
- `paths.productDoc`, `designDoc`, `securityDoc` — the project docs (default `docs/PRODUCT.md`, `docs/DESIGN.md`, `docs/SECURITY.md`);
- `paths.tempDir` — where the approved plan is saved (default `.claude/temp`).

## Argument parsing

`$ARGUMENTS` is whitespace-separated and order-independent. Classify each token:

- matches `ticket.pattern` on its own → ticket key;
- `#123`, or a URL containing `/issues/` → GitHub issue;
- contains `figma.com` → Figma URL;
- any other URL → a reference page (spec, wiki, design doc);
- anything else → free text that supplements, or, with no ticket found, replaces, the ticket.

With no arguments, take the branch name (`git branch --show-current`) and look for `ticket.pattern` at its start. If nothing resolves, plan an ad hoc feature with no ticket and say so explicitly.

If the ticket was already fetched earlier in this conversation, reuse that summary instead of fetching again.

## Steps

1. **Ticket context.** For a GitHub issue, run `gh issue view <n> --comments`. For another tracker, use whichever connector or MCP server for it is connected in this session. Summarise: title, description, acceptance criteria, status. If it can't be fetched (bad key, no access, tool missing), say so plainly and ask the user for the requirements instead of blocking.
2. **Reference pages.** Fetch any reference URL given (or found in the ticket) with an available fetch tool or connector, and fold what is relevant into the scope. If none is available, say so and ask for the relevant part.
3. **Figma context — for scope, not implementation.** If a Figma URL was given, read each relevant frame with `get_design_context` and `get_screenshot` (`get_metadata` first if the node is a whole screen). If the frames can't be read, say so at the top of the reply rather than planning the UI from layer names or acceptance text. The goal is to learn *what* is to be built (screens, states, components); pixel and token extraction is `frontend-harness:figma-implementer`'s job during implementation.
4. **Related repositories (read-only).** If `paths.relatedRepos` lists any and they exist, use an `Explore` subagent (a whole second codebase is too much to read inline) to find the real endpoint paths, request/response shapes and enums the feature touches. Skip with a note in the plan if none is configured or present. Never edit them.
5. **Existing code patterns.** Search the codebase for the module the feature extends or the closest existing feature to copy, and for components, hooks and utilities that already cover part of it. Search directly when you know the folder; use an `Explore` agent only when you don't. Read the project docs (and an older conventions doc, `.claude/docs/component-conventions.md` or `paths.conventionsDoc`, if it still exists) and plan against them.
6. **Clarify before drafting.** Batch every open question from steps 1–5 — ambiguous acceptance criteria, field names not in a contract yet, missing design states, an endpoint that doesn't exist — into **one** `AskUserQuestion` round. Ask rather than guess; don't invent field names or endpoint paths.
7. **Draft the plan** with: a scope summary; a file-by-file breakdown grouped by layer (`layers` from config, else the project's own); suggested atomic-commit boundaries (one commit per layer is a good default); explicit non-goals; the changes to the project docs the work calls for (a new decision, a sentence that becomes false), as steps of the commit that needs them, including the creation of a missing doc the feature touches (`frontend-harness:project-docs`); for a change to UI, an **Accessibility** section saying how each new or changed control meets WCAG 2.2 AA (element or library component used, accessible name, keyboard behaviour, focus on open and close, how errors and status changes are announced, contrast and target size where the design is at risk); assumptions, labelled as assumptions and not facts; the original request, quoted (for a ticket, its link and acceptance criteria), with the answers from step 6; and a verification section that ends with `/frontend-harness:dod`, which runs the full gate once over the branch.
8. **Review the plan.** Write the draft to the plan file Plan Mode names, then run the `frontend-harness:plan-review` skill on it. An agent that has not seen this conversation checks the plan against the request and the code, proven defects are fixed in the file, and a one-screen brief goes on top. For a plan that touches one or two files and rests on no assumption, skip the agent and write only the brief, in that skill's format.
9. **Present the plan via `ExitPlanMode`** (it reads the plan file and takes no plan argument). This is the approval gate: the user can accept, accept with edits, or send you back to step 6 or 7. When they change something in the brief, carry it into the details as `plan-review` says before presenting again. Don't use a written "sound good?" in its place. If `ExitPlanMode` isn't in this session's tool list (Plan Mode isn't active), say so and ask the user to enter Plan Mode and run the skill again.
10. **Persist the approved plan** to `<tempDir>/plans/<ticket-key-or-slug>.md` once it is actually approved, including any edits the user asked for. It is the durable record `dod` can check later (for example whether a Figma URL was in scope), independent of the session's own plan state.

## Non-goals

- Doesn't write implementation code.
- Doesn't change a ticket's status or comment on it.
- Doesn't extract design tokens at implementation fidelity.
- Doesn't run lint, build, tests or a code review: there is no code to check yet.
