# Review rules

Read by the built-in `/code-review` and by `frontend-harness:code-reviewer`, from the default branch. Keep it short:
only what a reviewer can't tell from the code. Add a rule when a review misses a real bug.

## Important here

<!-- fill in: what breaks users or data in this project, e.g.
- A permission check missing on any path to an action it guards.
- Cached data of one user shown to another.
- A request whose failure the screen does not show. -->

## Nits

Report at most five. Leave out what the linter, formatter or typecheck catches.

## Skip

<!-- fill in: generated files, lockfiles, vendored code, snapshots. -->

## Evidence

Each finding names the file and line and says what goes wrong. A claim about behaviour points at the code that
shows it, not at a name.
