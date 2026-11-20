---
paths:
  - 'src/**/*.test.ts'
  - 'src/**/*.test.tsx'
---

# Tests

<!-- fill in: adjust the `paths` globs above to this project's test file layout. -->

- Read the project's testing doc (for example `.claude/docs/testing-patterns.md`, if it has one) before writing or restructuring a test.
- Tests sit next to the file they cover: `foo.ts` → `foo.test.ts`, `Foo.tsx` → `Foo.test.tsx`.
- Run just the file you're working on, using the project's single-file test command (`commands.testFile` in `.claude/frontend-harness.json`, e.g. `npm run test -- <path>`) rather than the whole suite while iterating.
- A behaviour you document in a comment or doc is best pinned by an assertion here; see `.claude/rules/doc-claims.md`.
