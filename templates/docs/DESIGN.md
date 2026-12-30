# Design

How the product looks, behaves and is built. Agents read this before writing or reviewing code; keep it short and
true: a rule the code doesn't follow is worse than no rule. A `<!-- fill in -->` mark is an open question, not a rule.

## Interface

- **Reuse before building.** Search for a component, hook or utility that already covers it, the UI kit included.
  Don't hand-roll a primitive (button, input, select, dialog) the component library ships.
- **Check the library before guessing.** When a library component behaves unexpectedly, read its current
  documentation (Context7) or source before working around it; no raw-HTML fallback or `!important` override of its
  internals without asking.
- **Accessible by default (WCAG 2.2 AA).** Every control has an accessible name, works by keyboard and shows its error through
  the field's own error mechanism.
- **Values come from design tokens.** Colours, spacing, radii and type sizes are not literals; inline styles are
  only for values the code computes.
- **Narrow layout first**, then wider screens.
- **Every request has its states:** loading, empty, error. None of them claims something false.
- <!-- fill in: where tokens live, icon set, tone of interface text. -->

## Architecture

- **Business logic stays out of UI components.** Rules, data shaping and side effects live in hooks and utilities
  next to the feature.
- **Server state and client state are different things.** API data belongs to the data-fetching layer and is not
  copied into a second store or `useState`.
- **One owner per piece of state; derive the rest.**
- **Names and folders follow what the project already does.**
- <!-- fill in: folder layout, where feature code and the API layer live, component file structure. -->

## Decisions

Architecture and design decisions, newest first: date, decision, why, what was rejected. Replace an entry that no
longer holds; don't keep both.
