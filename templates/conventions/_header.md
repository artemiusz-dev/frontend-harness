# Component conventions

Stack-specific rules for building components in this project. The `frontend-harness:component-conventions` skill reads this file; its generic principles (reuse before building, logic out of UI, validate at the boundary, server vs client state, accessibility, tokens) apply on top.

Sections below were assembled by `/frontend-harness:init` from the dependencies it found. Edit them to match what the code really does: a rule the code doesn't follow is worse than no rule. Delete a section the project doesn't need.

## File structure

<!-- fill in: the component folder layout, e.g.
ComponentName/
  ComponentName.tsx
  ComponentName.module.scss
  index.ts   (re-export)
and where feature code lives (`features/<domain>` with api / hooks / schemas / types). -->
