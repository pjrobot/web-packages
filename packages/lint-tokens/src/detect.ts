/**
 * Finding raw design values in a piece of text: a string's contents, a CSS declaration's value,
 * a class list. Nothing here knows about files or languages; `scan.ts` decides which text to
 * hand over and whether named colours count there.
 */

export type RuleId =
  | "color-hex"
  | "color-function"
  | "color-named"
  | "tailwind-color"
  | "tailwind-spacing"
  | "tailwind-font-size"
  | "tailwind-radius";

export const RULE_IDS: readonly RuleId[] = [
  "color-hex",
  "color-function",
  "color-named",
  "tailwind-color",
  "tailwind-spacing",
  "tailwind-font-size",
  "tailwind-radius",
];

/** The rules about a size scale: each flags a non-zero length in an arbitrary value. */
export type ScaleRuleId = "tailwind-spacing" | "tailwind-font-size" | "tailwind-radius";

export const SCALE_RULE_IDS: readonly ScaleRuleId[] = [
  "tailwind-spacing",
  "tailwind-font-size",
  "tailwind-radius",
];

export interface ScaleOptions {
  /** Tailwind utilities whose arbitrary values the rule checks, e.g. `p`, `gap-x`. */
  utilities: ReadonlySet<string>;
  /** Arbitrary values allowed everywhere, e.g. `1px`. */
  allow: ReadonlySet<string>;
}

/** A raw value found at `start..end` of the text that was searched. */
export interface Match {
  rule: RuleId;
  start: number;
  end: number;
  value: string;
}

export interface DetectOptions {
  rules: ReadonlySet<RuleId>;
  /** Utilities and allowed values for each size-scale rule. */
  scales: Readonly<Record<ScaleRuleId, ScaleOptions>>;
}

/** The CSS Color 4 named colours, less `transparent` and `currentcolor`, which are not values. */
export const NAMED_COLORS: ReadonlySet<string> = new Set(
  (
    "aliceblue antiquewhite aqua aquamarine azure beige bisque black blanchedalmond blue " +
    "blueviolet brown burlywood cadetblue chartreuse chocolate coral cornflowerblue cornsilk " +
    "crimson cyan darkblue darkcyan darkgoldenrod darkgray darkgreen darkgrey darkkhaki " +
    "darkmagenta darkolivegreen darkorange darkorchid darkred darksalmon darkseagreen " +
    "darkslateblue darkslategray darkslategrey darkturquoise darkviolet deeppink deepskyblue " +
    "dimgray dimgrey dodgerblue firebrick floralwhite forestgreen fuchsia gainsboro ghostwhite " +
    "gold goldenrod gray green greenyellow grey honeydew hotpink indianred indigo ivory khaki " +
    "lavender lavenderblush lawngreen lemonchiffon lightblue lightcoral lightcyan " +
    "lightgoldenrodyellow lightgray lightgreen lightgrey lightpink lightsalmon lightseagreen " +
    "lightskyblue lightslategray lightslategrey lightsteelblue lightyellow lime limegreen linen " +
    "magenta maroon mediumaquamarine mediumblue mediumorchid mediumpurple mediumseagreen " +
    "mediumslateblue mediumspringgreen mediumturquoise mediumvioletred midnightblue mintcream " +
    "mistyrose moccasin navajowhite navy oldlace olive olivedrab orange orangered orchid " +
    "palegoldenrod palegreen paleturquoise palevioletred papayawhip peachpuff peru pink plum " +
    "powderblue purple rebeccapurple red rosybrown royalblue saddlebrown salmon sandybrown " +
    "seagreen seashell sienna silver skyblue slateblue slategray slategrey snow springgreen " +
    "steelblue tan teal thistle tomato turquoise violet wheat white whitesmoke yellow yellowgreen"
  ).split(" "),
);

/** The default spacing utilities: padding, margin, gap and space-between, in every direction. */
export const DEFAULT_SPACING_UTILITIES: readonly string[] = [
  ..."p px py pt pr pb pl ps pe".split(" "),
  ..."m mx my mt mr mb ml ms me".split(" "),
  ..."gap gap-x gap-y space-x space-y".split(" "),
  ..."scroll-p scroll-px scroll-py scroll-pt scroll-pr scroll-pb scroll-pl scroll-ps scroll-pe".split(
    " ",
  ),
  ..."scroll-m scroll-mx scroll-my scroll-mt scroll-mr scroll-mb scroll-ml scroll-ms scroll-me".split(
    " ",
  ),
];

/** The default font-size utility: `text-[13px]`. A colour in `text-[…]` is `tailwind-color`. */
export const DEFAULT_FONT_SIZE_UTILITIES: readonly string[] = ["text"];

/** The default radius utilities: `rounded` and every side and corner. */
export const DEFAULT_RADIUS_UTILITIES: readonly string[] = [
  "rounded",
  ..."t r b l s e x y tl tr br bl ss se es ee".split(" ").map((side) => `rounded-${side}`),
];

export const DEFAULT_SCALE_UTILITIES: Readonly<Record<ScaleRuleId, readonly string[]>> = {
  "tailwind-spacing": DEFAULT_SPACING_UTILITIES,
  "tailwind-font-size": DEFAULT_FONT_SIZE_UTILITIES,
  "tailwind-radius": DEFAULT_RADIUS_UTILITIES,
};

/**
 * Whether a CSS property (kebab or camel case) takes a colour, so that a bare word like `red` in
 * its value is a colour rather than, say, a variant name.
 */
export function isColorProperty(name: string): boolean {
  const kebab = name.startsWith("--")
    ? name.toLowerCase()
    : name.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`).toLowerCase();
  if (kebab.startsWith("--")) return true;
  if (/(?:^|-)colou?r$/.test(kebab)) return true;
  if (/^border(?:-(?:top|right|bottom|left|block|inline)(?:-(?:start|end))?)?$/.test(kebab)) {
    return true;
  }
  return [
    "background",
    "fill",
    "stroke",
    "outline",
    "box-shadow",
    "text-shadow",
    "text-decoration",
    "column-rule",
    "bgcolor",
  ].includes(kebab);
}

const HEX = /(?<![\w&#$])#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3,4})(?![\w-])/g;
const COLOR_FUNCTION = /(?<![\w-])(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)\(/gi;
const NAMED = new RegExp(`(?<![\\w-])(?:${[...NAMED_COLORS].join("|")})(?![\\w-])`, "gi");
const LENGTH =
  /(?<![\w.])(-?(?:\d+\.?\d*|\.\d+))(px|rem|em|ch|ex|vh|vw|vmin|vmax|svh|lvh|dvh|svw|lvw|dvw|cqw|cqh|cqi|cqb|lh|rlh|pt|pc|cm|mm|in|%)(?![\w])/gi;

/**
 * `bg-[#fff]`, `hover:p-[13px]`, `-m-[3px]`, `border-[color:var(--x)]`. Group 1 is the utility
 * (with any leading `-`), group 2 the bracketed value.
 */
const TAILWIND_ARBITRARY = /(?<![\w-])(-?[a-z][a-z0-9]*(?:-[a-z0-9]+)*)-\[([^\]\s'"`]+)\]/g;

/** `[color:red]`, `[--brand:#123456]`: an arbitrary property. */
const TAILWIND_PROPERTY = /(?<![\w-])\[(--[\w-]+|[a-z][a-z-]*):([^\]\s'"`]+)\]/g;

/** Index of the `)` closing the `(` at `open`, or -1. */
function closingParen(text: string, open: number): number {
  let depth = 0;
  for (let i = open; i < text.length; i++) {
    const c = text[i];
    if (c === "(") depth++;
    else if (c === ")") {
      depth--;
      if (depth === 0) return i;
    }
  }
  return -1;
}

/** Hex and colour-function literals in `text`. Named colours only when `named` is set. */
export function colorLiterals(text: string, named: boolean, rules: ReadonlySet<RuleId>): Match[] {
  const found: Match[] = [];

  if (rules.has("color-hex")) {
    for (const m of text.matchAll(HEX)) {
      found.push({ rule: "color-hex", start: m.index, end: m.index + m[0].length, value: m[0] });
    }
  }

  if (rules.has("color-function")) {
    for (const m of text.matchAll(COLOR_FUNCTION)) {
      const open = m.index + m[0].length - 1;
      const close = closingParen(text, open);
      if (close === -1) continue;
      const args = text.slice(open + 1, close);
      // `rgb(var(--accent) / 50%)`, `oklch(from var(--x) l c h)`: built from a token, not raw.
      if (args.includes("var(") || !/\d/.test(args)) continue;
      found.push({
        rule: "color-function",
        start: m.index,
        end: close + 1,
        value: text.slice(m.index, close + 1),
      });
    }
  }

  if (named && rules.has("color-named")) {
    for (const m of text.matchAll(NAMED)) {
      found.push({ rule: "color-named", start: m.index, end: m.index + m[0].length, value: m[0] });
    }
  }

  return found;
}

/** Whether a decoded arbitrary value is, or contains, a colour literal. */
function hasColor(value: string): boolean {
  const all: ReadonlySet<RuleId> = new Set(["color-hex", "color-function", "color-named"]);
  return colorLiterals(value, true, all).length > 0;
}

/** Whether a value holds a non-zero length, e.g. `13px` or `calc(100%-2px)`, not `0px`. */
function hasLength(value: string): boolean {
  return [...value.matchAll(LENGTH)].some((l) => Number.parseFloat(l[1] ?? "0") !== 0);
}

/** Tailwind's `_` stands for a space inside an arbitrary value; `\_` is a literal underscore. */
function decode(value: string): string {
  return value.replace(/(?<!\\)_/g, " ").replace(/\\_/g, "_");
}

/** Arbitrary Tailwind colour, spacing, font-size and radius values in a class list. */
export function tailwindValues(text: string, options: DetectOptions): Match[] {
  const found: Match[] = [];
  const colour = options.rules.has("tailwind-color");
  const scales = SCALE_RULE_IDS.filter((rule) => options.rules.has(rule));
  if (!colour && scales.length === 0) return found;

  for (const m of text.matchAll(TAILWIND_ARBITRARY)) {
    const [whole, utility = "", raw = ""] = m;
    const typed = /^([a-z-]+):(.*)$/.exec(raw);
    const hint = typed?.[1];
    const value = decode(typed ? (typed[2] ?? "") : raw);
    const match = { start: m.index, end: m.index + whole.length, value: whole };

    if (hint === "color" || (hint === undefined && hasColor(value))) {
      if (colour) found.push({ rule: "tailwind-color", ...match });
      continue;
    }
    if (hint !== undefined && hint !== "length" && hint !== "percentage") continue;
    if (!hasLength(value)) continue;
    const base = utility.replace(/^-/, "");
    const rule = scales.find((r) => options.scales[r].utilities.has(base));
    if (rule && !options.scales[rule].allow.has(value)) found.push({ rule, ...match });
  }

  if (colour) {
    for (const m of text.matchAll(TAILWIND_PROPERTY)) {
      const [whole, property = "", raw = ""] = m;
      const value = decode(raw);
      const literal = colorLiterals(value, isColorProperty(property), options.rules).length > 0;
      if (literal) {
        found.push({
          rule: "tailwind-color",
          start: m.index,
          end: m.index + whole.length,
          value: whole,
        });
      }
    }
  }

  return found;
}

/**
 * `#145` in "the #145 fix" is an issue number. A three- or four-digit hex made only of digits
 * is taken for one in free text, unless it is the whole text: `"#333"` is still a colour, and
 * so is `#333` as the value of a colour property, which the caller does not pass as prose.
 */
function isIssueReference(match: Match, text: string): boolean {
  return (
    match.rule === "color-hex" && /^#\d{3,4}$/.test(match.value) && text.trim() !== match.value
  );
}

/**
 * Everything raw in one piece of text, with matches inside a Tailwind class (which already
 * reports the colour it holds) dropped. `named` says whether a bare colour word counts here;
 * `prose` that the text may be free text, such as a JavaScript string that is not the value of
 * a colour property.
 */
export function detect(
  text: string,
  named: boolean,
  options: DetectOptions,
  prose = false,
): Match[] {
  const classes = tailwindValues(text, options);
  const literals = colorLiterals(text, named, options.rules).filter(
    (l) =>
      !classes.some((c) => l.start >= c.start && l.end <= c.end) &&
      !(prose && isIssueReference(l, text)),
  );
  return [...classes, ...literals].sort((a, b) => a.start - b.start);
}

/**
 * `property: value` pairs in CSS-like text, e.g. a stylesheet with its comments blanked out, or
 * a string such as `"color: red; padding: 2px"`. Offsets are of the value within `text`.
 */
export function declarations(text: string): { property: string; value: string; start: number }[] {
  const found: { property: string; value: string; start: number }[] = [];
  const pattern = /(?:^|[{;\s])(--[\w-]+|-?[a-zA-Z][\w-]*)\s*:\s*([^;{}]*)(?=[;}]|$)/g;
  for (const m of text.matchAll(pattern)) {
    const [whole, property = "", value = ""] = m;
    found.push({ property, value, start: m.index + whole.length - value.length });
  }
  return found;
}
