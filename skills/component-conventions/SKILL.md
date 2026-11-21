---
name: component-conventions
description: Conventions for building React components in this project — reuse before building, where logic lives, validating external data, server versus client state, accessibility and design tokens — plus the project's own stack rules (UI kit, forms, data fetching, global state, styling) from its conventions doc. Use when creating, reviewing or refactoring a component, a form or a data-fetching hook.
---

# Component conventions

## Setup

The stack-specific rules live in the project, not in this plugin. Read the conventions doc at `paths.conventionsDoc` from `.claude/frontend-harness.json` (default `.claude/docs/component-conventions.md`) and the project's `CLAUDE.md`. Where the doc is stricter than the principles below, follow the doc. If the doc doesn't exist, say so once, apply the principles, and follow what the surrounding code already does; `/frontend-harness:init` can generate the doc from the project's dependencies.

## Principles

These hold on any stack.

- **Reuse before building.** Before writing a component, hook or utility, search for one that already covers it, including what the UI kit provides. Extend an existing one rather than duplicating it. Don't hand-roll a primitive (button, input, select, dialog) the project's component library already ships.
- **Keep business logic out of UI components.** Rules, data shaping and side effects belong in hooks and utilities next to the feature; a component renders and wires.
- **Validate data where it enters.** API responses, URL and query parameters, storage and form input are parsed against a schema at the boundary, not trusted as typed. Types describe what you validated, never replace validating.
- **Server state and client state are different things.** Data that comes from the API belongs to the data-fetching layer (cache, loading and error states come from it). Global client state is for state shared across distant parts of the tree. State local to one component tree stays local. Don't copy server data into a second store or into `useState`.
- **One owner per piece of state; derive the rest.** Don't store what you can compute from props or state.
- **Accessible by default.** Every interactive control has an accessible name (a bound label, or `aria-label` only where there is no visible one), is operable by keyboard, and shows its error through the form field's own error/description mechanism rather than loose text.
- **Take values from design tokens.** Colours, spacing, radii and type sizes come from the project's tokens or theme, not from literals. Inline styles are for values only the code can compute (a measured width, a transform), not for static values.
- **Responsive on purpose.** Build the narrow layout first and enhance for wider screens, unless the project's CLAUDE.md says otherwise.
- **Check the library before guessing.** If a component of a library behaves unexpectedly or its usage is unclear, read its current documentation (a docs connector such as `context7`, if installed) or its source before working around it. If still unclear, ask rather than falling back to unstyled raw HTML or overriding its internals with `!important`.
- **Name by convention.** Component and file names, folder layout and hook names (`use<Resource>`) follow what the project already does; the conventions doc records it.

## When reviewing

Report a deviation from the conventions doc or from the principles with the file and line, and say which rule it breaks. A deviation the surrounding code also makes is a pre-existing pattern: mention it, but don't present it as a defect of this change.
