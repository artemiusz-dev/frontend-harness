---
paths:
  - '**/*.ts'
  - '**/*.tsx'
  - '**/*.js'
  - '**/*.jsx'
---

# Mark temporary code

Mock/placeholder data, hardcoded stand-ins, knowingly-incomplete implementations, and undecided behavior ("TBD") all get a marker comment directly above them. One marker covers all four: `TODO`.

## Format

`// TODO: <imperative> once <unblocking condition>`

- Imperative verb first — `remove`, `replace`, `wire up`, `reintroduce`.
- An `once …` clause naming what unblocks it: a backend capability, a design, a decision. Condition-based, not date- or ticket-based — don't use the `TODO(TICKET):` form.
- One sentence, sentence case. In JSX: `{/* TODO: … */}`. Wrapping onto a second line is fine, but keep `TODO: <verb> once <condition>` on the first line so a one-line grep still finds the condition; put any extra context after an em dash or on the wrapped line.
- Never leave the `once` clause dangling mid-sentence.
- Check the condition is actually still unmet before copying a nearby marker's wording — a marker whose endpoint has since shipped is worse than none, because it stops anyone from looking.
- When citing an example, anchor it to a file and symbol rather than a line number. Line numbers rot.

Match these:

```ts
// TODO: remove once the orders API returns a customer name
// TODO: replace once the design for the empty state is final
```

## Where the marker goes

Directly above the temporary symbol or statement, and not only at the top of the file. A placeholder's **consumption site** in live code needs its own marker too, because nothing else tells a reader the value isn't measured.

For example, in a hook that returns a hardcoded `errors: []` until the API reports errors, put the marker above that single property, and another above any component that renders it as if it were real.

## When to add one

- **Code you write**: always, in the same change.
- **Pre-existing unmarked temporary code**: only if it sits inside the function or block your change already touches. Otherwise leave it alone and mention it in your response — this rule does not override the surgical-changes rule in `CLAUDE.md`.

## Annotation is the minimum, not the whole job

Adding the marker is always the first obligation, and when you're mid-task on something unrelated it's also the last one — don't let a marker turn into a detour.

Beyond that, placeholder data in live runtime paths counts as tech debt, so it's fair to surface: name it in a review or in your response when you're working nearby, and remove it once the real field exists.

Three limits on that:

- **Don't fabricate values to fill a gap.** When a value isn't reported, render an explicit "unknown" state (a dash, an empty state) rather than an invented number.
- **Surfacing a placeholder isn't the same as ripping it out.** Most are waiting on a backend field; deleting one with no real source behind it just breaks a page. Flag it, don't unilaterally remove it. But check the response first — a field that was missing when the placeholder was written may be reported by now.
- **Don't put "Mock" in the identifier name** — name it after what it does (`readStoredSettings`, not `readMock`). "Mock" is fine in the marker comment itself.
