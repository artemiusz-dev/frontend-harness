
## UI kit: HeroUI

- Use HeroUI components exclusively for primitives (the installed version is in `package.json`; behaviour differs between major versions). Icons come from <!-- fill in: the project's icon set -->, not from a second icon library.
- Before building a primitive (button, input, select, modal, dropdown) by hand, check whether HeroUI provides it.
- Compose HeroUI components rather than wrapping them in extra elements and styling layers.
- Theme overrides go through HeroUI's theming API or the Tailwind config; never override its internals with `!important` or deeply nested selectors on its class names.
- Where the design needs something HeroUI doesn't cover, build a component in the same visual language (the project's spacing and colour tokens), not a one-off unstyled element.
- If a component misbehaves or its usage is unclear, check its current docs first, then ask; don't fall back to raw HTML without approval.
- <!-- fill in: labelled-component rules for accessibility (which sub-component supplies the accessible name for each control). -->
