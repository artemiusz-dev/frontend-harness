# frontend-harness

A Claude Code plugin: skills, agents and hooks for frontend projects. It lives in `.claude/` because the validator
rejects a `CLAUDE.md` at a plugin root.

- `npm test` runs every `*.test.cjs`. `claude plugin validate . --strict` must pass.
- A change under a `shipped` path in `release.json` needs a version bump and a CHANGELOG section (CONTRIBUTING.md).
- `claude plugin eval .` costs model calls; run the cases a change can affect.
- A CI job or matrix version that is renamed also needs the repository ruleset on `main` updated, or pull requests
  wait for a check that never arrives.
- Hooks are CommonJS on the Node standard library only.
