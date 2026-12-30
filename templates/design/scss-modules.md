
## Styling: SCSS modules

- SCSS modules (`Component.module.scss`) are the default for component styles.
- Static values (colour, padding, font size, spacing) belong in the module, not in inline `style={{}}`. Inline styles are for values only the code can compute (a measured width, a transform, a computed grid size).
- Take colours, spacing and radii from the project's tokens (<!-- fill in: path to the variables / mixins file -->), not literals.
- Utility classes (Tailwind and similar) are for one-off layout tweaks where a whole module would be overkill, not the primary approach. <!-- fill in or delete if the project doesn't use a utility framework. -->
- <!-- fill in: nesting depth limit, naming scheme, breakpoint mixins. -->
