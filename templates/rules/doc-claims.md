---
paths:
  - '.claude/docs/**/*.md'
  - 'docs/**/*.md'
  - 'src/**/*.ts'
  - 'src/**/*.tsx'
---

# Claims about behaviour

Review tends to pass the code and fail the prose written about it, so a sentence that says what the code does — in a comment, a doc or a findings-queue entry — gets the same care as the code.

- **Check the tests before asserting.** Before writing that something polls every N seconds, refuses a value, or cannot happen, search the tests and the findings queue for it. If an assertion already says it, cite that. If one contradicts your sentence, believe the assertion.
- **Explain only what the edit needs.** Correcting a stale number in a comment doesn't require re-deriving why the surrounding logic is sound. Fix the number; leave the reasoning alone unless it is the thing that's wrong.
- **Pin a claim that matters; weaken one that can't be pinned.** "The save is refused" earns a test. Prefer a sentence naming what is observable ("a run can be reported as never started") over one explaining the mechanism behind it.
- **Read the call path to a constant before naming it.** Similar names aren't interchangeable: two refresh-interval constants can both set a polling cadence, several times apart, in different situations.
- **The UI is not verification.** A disabled control proves what was drawn, not what the field holds. Assert what a test or the library source shows.
- **Check citations yourself.** Before writing "pinned by `X.test.ts`", grep for that test.
- **Check counts.** A figure in a doc ("12 open entries") is a claim: recount it from the source when you touch the doc. With `hooks.verifyDocClaims` enabled, the `verify-doc-claims` hook recounts the configured tables after each edit and says which figure is stale; it checks counts only, so citations and prose are still yours to verify.
