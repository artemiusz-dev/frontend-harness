---
name: project-docs
description: The project's principles and decisions in docs/PRODUCT.md, docs/DESIGN.md and docs/SECURITY.md — read them before planning, building, changing or reviewing a feature, component, form or data flow, and create or update them when a decision about product, design, architecture or security is made, or when a change makes them out of date.
---

# Project docs

Three files hold what the project has decided. This plugin ships templates; the content belongs to the project.

| Doc | Holds | Config key |
| --- | ----- | ---------- |
| `docs/PRODUCT.md` | what and why, users, settled trade-offs, what is out of scope | `paths.productDoc` |
| `docs/DESIGN.md` | interface and architecture rules, stack rules, design decisions | `paths.designDoc` |
| `docs/SECURITY.md` | data, access, input, secrets, accepted risks | `paths.securityDoc` |

The keys live in `.claude/frontend-harness.json`.

## Use them

Read the ones the task touches before you plan, write or review, and follow them over your own habits. A
`<!-- fill in -->` mark is an open question, not a rule. If the request contradicts a doc, say so and ask which
holds; then change the code or the doc, not neither.

## Older conventions doc

While `.claude/docs/component-conventions.md` (or `paths.conventionsDoc`) exists, its rules hold as part of the design
doc. To move them, add them to `DESIGN.md`; if it already existed, show what you will add and ask first. Then ask
before deleting the old file.

## Current specs and best practices: Context7

Use the `context7` plugin (recommended, not required). Whenever you write or refresh a rule about a library, framework or tool in
these docs, look it up there first, for the version the project installs, and don't write it from memory. That covers
new docs, rules added later, and a dependency's major upgrade, after which you recheck the rules that name it. Send
library names and questions only, never project code or anything from the docs. If Context7 can't answer (no tool, a
rate limit, no match), use the library's official documentation; if you can't reach that either, leave the rule out and
tell the user what was not checked.

## Create a missing one

In a project that uses this harness, a missing doc gets created, not worked around. Start from
`${CLAUDE_SKILL_DIR}/../../templates/docs/<name>.md` and never overwrite an existing file.

**New project** (little or no product code yet): don't leave the docs empty. Start them with best practices for the
chosen stack:

- the template's rules, plus each preset from `${CLAUDE_SKILL_DIR}/../../templates/design/` that matches a dependency:
  `react-hook-form` or `zod` → `react-hook-form-zod`; `@tanstack/react-query` → `tanstack-query`;
  `@reduxjs/toolkit` → `redux-toolkit`; `@heroui/*` → `heroui`; `sass` or `sass-embedded` → `scss-modules`
  (before `## Decisions` in `DESIGN.md`);
- for the parts of the stack no preset covers (framework, router, build tool, auth library), a few rules in
  `DESIGN.md` and `SECURITY.md` from their current documentation (Context7, as above). Check the preset rules against
  it too.

Then ask the user the product questions, and the choices the stack leaves open, in one round, and write the answers
in. What they don't know stays `fill in`.

**Existing project:** fill the docs from the code, the README, `CLAUDE.md` and existing docs, and add a matching
preset only as far as the code follows it. The templates carry rules of their own: check each against the code, and
drop it or raise it with the user where the code goes against it; a `SECURITY.md` rule is always raised, never dropped
silently. Write only what you can point to. Where the code goes against a best
practice that matters (above all in security), don't write it down as a rule and don't silently write the practice
either: tell the user and ask. Intent the code can't show (users, trade-offs, non-goals, accepted risks) you ask
about, never invent.

The docs grow from there: as work reaches an area they don't cover yet, add what the code and the user's answers
settle about it.

In Plan Mode, or in a task that only reports, don't write: name the missing doc and put its creation in the plan or
the report.

## Keep them current

Update the doc **in the same change** as the work that alters it:

- a product, design, architecture or security decision was made, by the user or in an approved plan;
- the user corrected how something should be done, and it will apply again;
- the change makes a sentence in a doc false.

Edit the sentence that changed; don't append a second version beside it. Record a decision only if the user made or
approved it, with its reason. Don't record what the code already says plainly, the history of a task, secrets or
personal data. `SECURITY.md` in a public repository names no unfixed weakness. Tell the user in one line what you
changed in a doc.

## When reviewing

Report a deviation with the file and line, and quote the rule it breaks. A change that breaks a rule in
`SECURITY.md` is blocking, even where older code does the same. For the other two docs, a deviation the surrounding
code also makes is an existing pattern: mention it, don't present it as a defect of this change. A doc sentence the
change has made false is blocking until the doc or the code is fixed.

Removing or relaxing a rule in `SECURITY.md` takes the user's explicit yes, whatever the reason. Never edit a rule to
make a finding go away.
