# @peterramsay/theme-contrast

WCAG 2.2 contrast for an app's colour tokens. Read the themes out of the token stylesheet,
check the foreground/background pairs the app's components use, and fail a palette that falls
below AA in any theme. It's a test, not a lint: it runs in the app's own Vitest suite.

```sh
pnpm add -D @peterramsay/theme-contrast
```

## For the standard stylesheet

`standardThemes` and `structureProblems` read a token stylesheet of one shape: the light tokens
on bare `:root`, dark twice (under `prefers-color-scheme: dark` unless `data-theme="light"`, and
under `data-theme="dark"`), and print:

```ts
import { readFileSync } from "node:fs";
import {
  checkContrast,
  formatFailures,
  nonText,
  standardThemes,
  structureProblems,
  text,
} from "@peterramsay/theme-contrast";
import { describe, expect, it } from "vitest";

const css = readFileSync(new URL("../../app/globals.css", import.meta.url), "utf8");

const PAIRS = [
  text("ink", "bg", "body text"),
  text("accent-ink", "accent", "a primary button's label"),
  nonText("ring", "bg", "the focus outline"),
];

it("has the standard shape", () => {
  expect(structureProblems(css)).toEqual([]);
});

describe.each([...standardThemes(css)])("the %s theme", (name, tokens) => {
  it("passes WCAG 2.2 AA", () => {
    const failures = checkContrast(name, tokens, PAIRS);
    expect(failures, `\n${formatFailures(failures)}\n`).toEqual([]);
  });
});
```

`structureProblems` reports a missing block, a token whose value differs between the two dark
blocks (so system dark and a chosen dark theme drift apart), and a token defined only inside a
media or `[data-theme]` block.

## For any other stylesheet

`customPropertiesByBlock(css)` returns every block's custom properties, keyed by its at-rules
and selector joined with `>` (for example `@media print > :root`). `layer(blocks, ...keys)` lays
blocks over one another in order, as the cascade does, and follows `var(--x)` chains. A site
with per-section themes builds its own list:

```ts
const blocks = customPropertiesByBlock(css);
const theme = layer(blocks, '[data-section="docs"]', '[data-section="docs"][data-tone="night"]');
```

## Pairs and values

`text(fg, bg, note)` needs 4.5:1 (1.4.3) and `nonText(fg, bg, note)` needs 3:1 (1.4.11). A pair
that isn't listed isn't checked, so list one whenever a component puts a token on another.

A token that is missing, or isn't a `#rgb`/`#rrggbb` colour (a `color-mix()`, a keyword, an
unresolved `var()`), fails by default, so nothing passes unchecked. `{ unresolved: "skip" }`
leaves such pairs out, for a stylesheet that mixes colours the maths can't read.
