# Known issues

The queue of findings that were real but not fixed in the change that surfaced them: out of scope,
a deferred review item, a latent bug, something blocked on another team. Writing a finding down
here is how you move on without widening scope — and how a reviewer knows it was seen, not missed.

<!-- This is a single-file template. When it grows, split entries into per-area files under
`.claude/docs/known-issues/` and keep this file as the index. -->

## At a glance

<!-- Optional. If you keep these figures, the `verify-doc-claims` hook can recount them on every
edit: set `hooks.verifyDocClaims` in `.claude/frontend-harness.json` (see
`config/frontend-harness.example.json`). Delete this table if you don't want the counts. -->

| Where                          | Open |
| ------------------------------ | ---- |
| **P1 — blocks users**          | 0    |
| **P2 — worth scheduling**      | 1    |
| **P3 — opportunistic**         | 0    |

## Open

<!-- Newest first within each priority. Delete the example entries. -->

### P1 — blocks users or corrupts data

_None._

### P1 — blocks users or corrupts data

_None._

### P2 — worth scheduling

- **Example: stale cache after role change.** What happens, where (`path/to/file.ts`, symbol — not
  a line number), why it was not fixed here, and what would unblock or fix it. Found: YYYY-MM-DD.

### P3 — opportunistic

_None._

## Fixed

<!-- Move an entry here, with the fixing commit or PR, in the same change that fixes it. -->

## Maintaining this file

- **Add an entry in the same change that surfaces the finding.** One bullet: bold title, then what
  happens, where it lives, why it isn't fixed now, and what would fix or unblock it. Cite the file
  and symbol, not a line number.
- **Move an entry out in the same commit that fixes it.** Don't leave fixed items in the open list.
- **Check before asserting.** Before writing that something "cannot happen" or "is already
  covered", search the tests; if an assertion says otherwise, believe it.
- **One finding per entry.** If two findings share a cause, link them instead of merging them.
- **Don't file someone else's in-review findings here.** This queue records this repository's own
  deferred work.
- **Keep any count honest.** If you keep a summary table with counts, recount it when you add or
  remove an entry.
