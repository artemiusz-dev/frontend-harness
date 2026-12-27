# Contributing

## Setup

One command per clone enables the git hooks in `.githooks` for this clone only:

```bash
node scripts/dev-setup.cjs           # --check reports the state without changing anything
npm test                             # every *.test.cjs under hooks/ and scripts/, no dependencies
```

- `commit-msg`: the subject must be `type(scope): subject`, at most 72 characters. Types: `feat fix docs
  test chore refactor perf build ci revert`. The scope is required. `!` before the colon marks a breaking
  change. Merge, Revert, `fixup!` and `squash!` subjects are exempt.
- `pre-push`: runs `npm test`.

Common scopes: `hooks`, `skills`, `agents`, `templates`, `config`, `release`, `ci`, `docs`, `deps`, `dev`.
Example: `fix(hooks): skip lint-fix when eslint is global only`.

## Versions

The version lives in `.claude-plugin/plugin.json` and is mirrored in `package.json`; a test fails when
they differ. `marketplace.json` carries no version. Versions follow SemVer:

- **patch**: fixes and internal changes that do not change how the plugin behaves for its users
- **minor**: new skills, agents, hooks or config keys; changed defaults
- **major**: removed or renamed skills, agents, hooks or config keys, or anything that breaks an
  existing project setup

Claude Code keeps installed copies of the plugin on the version in `plugin.json` until it changes, so a
change that users should receive needs a release.

## Releasing

A release happens in the pull request that makes the change; nobody runs anything after the merge.

1. A PR that changes what the plugin ships (`agents/`, `skills/`, `hooks/`, `templates/`, `config/`,
   `.claude-plugin/`; tests, fixtures and evals do not count) bumps the version:

   ```bash
   node scripts/release.cjs --prepare patch     # or minor / major, or an explicit X.Y.Z
   ```

   This writes the version into both manifests and adds a `## X.Y.Z - YYYY-MM-DD` heading to
   `CHANGELOG.md`. Describe the change under it and commit everything with the work.
2. The `version` check on the PR fails when shipped files changed without a bump, when the version is
   not greater than the base's, when its tag already exists, or when the CHANGELOG section is missing.
   A PR that changes only docs, tests or CI keeps the version and passes.
3. When the PR reaches `main` and the other checks are green, the `release` job tags the commit
   `vX.Y.Z` (annotated) and publishes a GitHub release with the CHANGELOG section as its notes.

Stacked PRs are checked against their own base, so each one bumps over the PR below it (for example
0.6.0, then 0.6.1). Two PRs that both target `main` with the same version: the second fails the check
once the first is tagged; bump it again with `--prepare`.

Without a PR, on `main`: `node scripts/release.cjs --bump patch --push` checks the tree and the
changelog, runs `npm test`, commits `chore(release): vX.Y.Z`, tags it and pushes both. A tag pushed by
hand is checked by the `tag` job against both manifests and the changelog.
