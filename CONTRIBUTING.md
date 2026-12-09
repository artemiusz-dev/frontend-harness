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
- `pre-push`: runs `npm test`; pushing `main` is blocked while the `plugin.json` version, or any earlier
  version in `CHANGELOG.md`, has no `v<version>` tag.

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

Write the `## X.Y.Z - YYYY-MM-DD` section at the top of `CHANGELOG.md` with the work and commit it.
Then, on `main`:

```bash
node scripts/release.cjs --bump patch        # or minor / major, or an explicit X.Y.Z
git push origin main vX.Y.Z                  # or add --push
```

`release.cjs` checks that the tree is clean, the branch is `main`, the version is new and greater and the
changelog section exists; runs `npm test`; writes the version into both manifests; commits
`chore(release): vX.Y.Z` and creates the annotated tag. CI verifies that a pushed tag matches both
manifests and the changelog.
