# Contributing

## Setup

One command per clone enables the git hooks in `.githooks` for this clone only:

```bash
node scripts/dev-setup.cjs           # --check reports the state without changing anything
npm test                             # every *.test.cjs under hooks/, scripts/ and skills/
```

- `commit-msg`: the subject must be `type(scope): subject`, at most 72 characters. Types: `feat fix docs
  test chore refactor perf build ci revert`. The scope is required. `!` before the colon marks a breaking
  change. Merge, Revert, `fixup!` and `squash!` subjects are exempt.
- `pre-push`: runs `npm test`.

Common scopes: `hooks`, `skills`, `agents`, `templates`, `config`, `release`, `ci`, `docs`, `deps`, `dev`.
Example: `fix(hooks): skip lint-fix when eslint is global only`.

## Versions

The version lives in `.claude-plugin/plugin.json` and is mirrored in `package.json`; CI fails when
they differ. `marketplace.json` carries no version. Versions follow SemVer:

- **patch**: fixes and internal changes that do not change how the plugin behaves for its users
- **minor**: new skills, agents, hooks or config keys; changed defaults
- **major**: removed or renamed skills, agents, hooks or config keys, or anything that breaks an
  existing project setup

Claude Code keeps installed copies of the plugin on the version in `plugin.json` until it changes, so a
change that users should receive needs a release.

## Releasing

A release happens in the pull request that makes the change; nobody runs anything after the merge. The
scheme is shared by all repositories and described in
[release-kit](https://github.com/artemiusz-dev/release-kit); `release.json` holds this repository's settings.

1. A PR that changes what the plugin ships (`shipped` in `release.json`) bumps the version:

   ```bash
   npx --yes --allow-git=root github:artemiusz-dev/release-kit#v1.1.0 --prepare patch   # or minor / major / X.Y.Z
   ```

   Describe the change under the new heading in `CHANGELOG.md` and commit everything with the work.
2. The `version` check on the PR fails when shipped files changed without a new version. A PR that changes
   only docs, tests or CI keeps the version and gets no tag.
3. When the PR reaches `main` and the other checks are green, the `release` job tags it `vX.Y.Z` and
   publishes a GitHub release with the CHANGELOG section as its notes.

A direct commit to `main` follows the same rule: it carries its own version.
