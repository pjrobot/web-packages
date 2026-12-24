# @peterramsay/lint-tokens

Fails on raw design values in component source outside the token files:

| Rule                 | Finds                                                                                                                                                              |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `color-hex`          | `#fff`, `#0b0b0c`, `#0b0b0c80`                                                                                                                                     |
| `color-function`     | `rgb()`, `rgba()`, `hsl()`, `hsla()`, `hwb()`, `lab()`, `lch()`, `oklab()`, `oklch()`, `color()`, unless built from a `var()`                                      |
| `color-named`        | `red`, `white`, `rebeccapurple`… as the value of a colour property: `color: red` in CSS, `{ color: "red" }`, `<Icon color="white" />`, `"border: 1px solid black"` |
| `tailwind-color`     | `bg-[#fff]`, `text-[rgb(…)]`, `border-[color:…]`, `shadow-[0_0_0_1px_#fff]`, `[color:red]`, behind any variant                                                     |
| `tailwind-spacing`   | `p-[13px]`, `gap-[0.7rem]`, `-m-[3px]`: a non-zero length in an arbitrary padding, margin, gap or space value                                                      |
| `tailwind-font-size` | `text-[11px]`, `text-[0.8rem]`: a non-zero length in an arbitrary `text-[…]` value                                                                                 |
| `tailwind-radius`    | `rounded-[2px]`, `rounded-t-[1px]`: a non-zero length in an arbitrary `rounded-*-[…]` value                                                                        |

A rule that every colour is a token holds only while something enforces it. This is the lint
that does.

```sh
pnpm add -D @peterramsay/lint-tokens
```

```json
{
  "scripts": { "lint": "biome check --error-on-warnings . && lint-tokens" }
}
```

```text
$ lint-tokens
app/page.tsx:2:24  tailwind-color  arbitrary colour bg-[#fff]: use a token utility such as bg-<token>
components/card.css:2:21  color-hex  raw colour #ddd: use a colour token
lint-tokens: 2 raw design values in 63 files
```

Exit status is 0 when clean, 1 with findings, 2 for a usage or config error. It reads the files
git would track (so `.gitignore` applies), parses JS and TS with Babel and scans CSS directly,
and skips files that cannot contain a finding without parsing them: a few hundred files take
well under a second.

## What counts as a value

Only text that is a value is scanned. In CSS that is each declaration's value and each `@apply`
list; comments, selectors (`#id`), quoted strings and `url()` are not. In JS and TS it is the
contents of string and template literals; comments, JSX text, regular expressions, type
annotations and import paths are not, so `// see #235` is never a colour.

Two judgement calls keep the noise down:

- **Named colours count only as a colour property's value.** `variant="red"` is a variant
  name; `color="red"` is a colour.
- **In free text, a three- or four-digit hex made only of digits is an issue number.**
  `it("keeps the prose (the #145 fix)")` is not a colour; `"#333"` on its own, `color: "#333"`
  and `"border: 1px solid #333"` are.

## Config

`lint-tokens.config.json` beside `package.json` (or `--config <file>`). Paths are relative to
the config file.

```json
{
  "$schema": "./node_modules/@peterramsay/lint-tokens/schema.json",
  "include": ["app/**", "components/**", "lib/**"],
  "exclude": ["**/*.test.ts"],
  "tokenFiles": ["app/globals.css"],
  "rules": {
    "tailwind-spacing": { "allow": ["1px"] }
  },
  "allow": [
    {
      "file": "app/layout.tsx",
      "value": "#f6f5f1",
      "rule": "color-hex",
      "reason": "<meta name=theme-color> cannot read a CSS variable; mirrors --bg"
    }
  ]
}
```

| Key          | Default                                            | Meaning                                                                                                                                                                                         |
| ------------ | -------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `include`    | every `.js .jsx .ts .tsx .mjs .cjs .mts .cts .css` | Globs to scan.                                                                                                                                                                                  |
| `exclude`    | none                                               | Globs to skip, on top of `node_modules`, build output and `.d.ts`.                                                                                                                              |
| `tokenFiles` | none                                               | The files that define the tokens. Skipped, because raw values are what they hold.                                                                                                               |
| `rules`      | all on                                             | `false` turns a rule off. The size-scale rules (`tailwind-spacing`, `tailwind-font-size`, `tailwind-radius`) also take `utilities` (replaces the list) and `allow` (values allowed everywhere). |
| `allow`      | none                                               | Accepted findings. `file` (path or glob) and `reason` are required; `value` (exact, as reported) and `rule` narrow it.                                                                          |

Every allowlist entry needs a reason, so the list reads as a set of decisions. An entry that no
longer matches anything fails the run, so the list cannot outlive the code it excused. Pass
`--list-allowed` to print what the allowlist accepted.

Given file arguments (`lint-tokens app/page.tsx`), it checks only those, still filtered by the
globs, and does not report unused entries.

## Library

```ts
import { lintTokens, loadConfig, formatText } from "@peterramsay/lint-tokens";

const result = lintTokens({ root: process.cwd(), config: loadConfig("lint-tokens.config.json") });
process.stdout.write(formatText(result));
```

`scanSource(text, fileName, detectOptions(config))` scans one file's text and returns matches
with offsets.

## Not covered

Arbitrary widths, heights and other sizes (`w-[13px]`, `h-[2px]`) are not flagged. A size-scale
rule's `utilities` list can take them on. Font stacks are not checked.
