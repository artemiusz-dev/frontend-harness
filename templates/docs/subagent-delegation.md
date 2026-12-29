# Subagent delegation

Delegate to a subagent when the work is a **sizeable search, review or exploration whose output is a conclusion rather than a file** — something you couldn't finish in a handful of tool calls. The main context is the scarce resource: everything a subagent reads and discards is context left free for the actual task. The counterweight is that an agent round-trip costs latency and tokens of its own, so the rule is not "always delegate" — the two lists below are the whole rule.

## Delegate these

| Work                                       | Agent                                                       | Why not inline                                                 |
| ------------------------------------------ | ----------------------------------------------------------- | -------------------------------------------------------------- |
| A sweep across many folders or features    | `Explore`, or `general-purpose` if it needs a shell         | One `Grep` per guessed folder, vs. one answer                  |
| Any read of a second, larger codebase      | `Explore`                                                   | The source never needs to enter the main context               |
| Reviewing changes before a push or PR      | `/frontend-harness:dod` (`code-reviewer` on each fix diff)  | Real linters quoted verbatim, plus eyes not on the first draft |
| Applying `dod`'s cleanup findings          | yourself, then `dod`'s re-review loop                       | The findings are already listed; a second pass re-reads them   |
| Building UI from a Figma node              | `frontend-harness:figma-implementer`, then `design-qa`      | See "Figma"                                                    |
| Checking changed UI in the browser         | `frontend-harness:ui-check`                                 | `dod` runs it on a UI diff |
| Understanding an unfamiliar subsystem      | `Plan`, or a code-explorer agent if you have one            | Tracing paths is read-a-lot-return-a-little                    |
| Questions about Claude Code / SDK / API    | `claude-code-guide`                                         | It has the docs; hook and skill syntax isn't guessable         |

When two or more of these are independent, launch them **in a single message with multiple `Agent` calls** so they run concurrently. Sequential calls for independent work is the most common way this rule gets applied wrong.

### Figma

`figma-implementer` and `design-qa` reach the Figma MCP tools directly (both the plugin and the claude.ai-connector prefixes are listed in their `tools:`; an unresolvable name is dropped silently). When the tools are missing or a Figma call fails, check which prefix the session exposes and whether a corporate endpoint filter is blocking the host (a 403 block page that reads like an auth failure) before touching OAuth — and stop the UI work loudly rather than building from a guess.

## Don't delegate these

- **A lookup in a file you can already name.** `Read`, `Grep`, or a language server's go-to-definition is cheaper and more exact than an agent round-trip.
- **The verification loop.** Lint, build and test commands: you need the raw output and the exit code, not an agent's summary of them. The one exception is `code-reviewer`, which runs the linters itself and quotes every finding verbatim.
- **Re-checking your own work.** Don't spawn an agent to double-check a change you just made or an answer you already have; `/frontend-harness:dod` is the review gate, and one extra verification round per task is the usual cost of doing otherwise.
- **The edit itself.** Under a surgical-changes rule most edits are a few lines in a file you've already identified; handing that to an agent adds latency and a second opportunity to drift outside the intended scope.
- **A decision that's the user's to make.** That's `AskUserQuestion`, not an agent. An agent cannot ask the user anything.
- **Two file-editing agents over overlapping paths.** Agents share the working tree, and an auto-fix hook such as `lint-fix` rewrites files under both of them mid-run. Keep parallel agents read-only, partition them to disjoint paths, or launch each with `isolation: "worktree"`.

## Writing the prompt

Delegation only pays off if the agent doesn't have to come back for more:

- **It starts with no conversation history.** Give it absolute paths, the concrete question, and the shape of the answer you want back. "Look into the billing stuff" wastes the whole round-trip.
- **Name the rules it can't infer.** An agent that will edit code needs to be told the project's house rules — the temporary-code marker (`.claude/rules/temporary-code.md`), the surgical-changes rule, the colocated-test requirement — in the prompt rather than assuming they carry over.
- **Its final report is not shown to the user.** Relay the conclusion in your own response; a finding that only exists in the agent's transcript didn't happen.
- **Don't re-run what you delegated.** Once an agent is searching, wait for it instead of grepping the same thing yourself.

## If delegation isn't happening at all

A session-level directive — for example `Do not call the AgentTool unless the user requested it`, injected by an IDE extension or the CLI invocation — outranks this document. It does **not** live in `.claude/settings.json`, `.claude/settings.local.json`, or `~/.claude/settings.json`, so grepping those for it comes up empty. Check the harness invocation before concluding the rule is broken.
