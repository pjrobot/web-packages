/**
 * Reading colour tokens out of a stylesheet: the custom properties in each block, a theme as
 * blocks layered the way the cascade layers them, and the four themes of the standard token
 * stylesheet: the light tokens on bare `:root`, dark under both `prefers-color-scheme: dark` and
 * `data-theme="dark"`, and print.
 */

/**
 * Every custom property, by the at-rules and selector that hold it, joined with " > "
 * (`@media print > :root`). Whitespace in a selector is collapsed to one space; comments are
 * dropped. Values are trimmed and lower-cased.
 */
export function customPropertiesByBlock(css: string): Map<string, Map<string, string>> {
  const blocks = new Map<string, Map<string, string>>();
  const stack: string[] = [];
  let buffer = "";
  const declare = () => {
    const match = /^\s*--([\w-]+)\s*:\s*([^;]+?)\s*$/.exec(buffer);
    if (match?.[1] && match[2] && stack.length > 0) {
      const key = stack.join(" > ");
      const block = blocks.get(key) ?? new Map<string, string>();
      block.set(match[1], match[2].toLowerCase());
      blocks.set(key, block);
    }
    buffer = "";
  };
  for (const ch of css.replace(/\/\*[\s\S]*?\*\//g, "")) {
    if (ch === "{") {
      stack.push(buffer.replace(/\s+/g, " ").trim());
      buffer = "";
    } else if (ch === ";") {
      declare();
    } else if (ch === "}") {
      declare();
      stack.pop();
    } else {
      buffer += ch;
    }
  }
  return blocks;
}

const VAR = /^var\(\s*--([\w-]+)\s*\)$/;

/**
 * The tokens of blocks laid over one another, in order, as the cascade does, with `var(--x)`
 * chains followed to their value. A missing block adds nothing; a reference to a missing token,
 * or a cycle, leaves the `var()` as it is, so a check reports it rather than guessing.
 */
export function layer(
  blocks: ReadonlyMap<string, ReadonlyMap<string, string>>,
  ...keys: string[]
): Map<string, string> {
  const raw = new Map<string, string>();
  for (const key of keys) for (const [name, value] of blocks.get(key) ?? []) raw.set(name, value);
  const resolve = (name: string, seen: Set<string>): string | undefined => {
    const value = raw.get(name);
    if (value === undefined) return undefined;
    const ref = VAR.exec(value)?.[1];
    if (!ref || seen.has(ref)) return value;
    return resolve(ref, new Set(seen).add(name)) ?? value;
  };
  return new Map([...raw.keys()].map((name) => [name, resolve(name, new Set([name])) ?? ""]));
}

/** The block keys the standard token stylesheet has, as customPropertiesByBlock names them. */
export const BLOCKS = {
  light: ":root",
  darkSystem: '@media (prefers-color-scheme: dark) > :root:not([data-theme="light"])',
  darkChosen: ':root[data-theme="dark"]',
  print: '@media print > :root, :root[data-theme="dark"], :root:not([data-theme="light"])',
} as const;

/** The four themes of a standard token stylesheet, by name: light, both darks, and print. */
export function standardThemes(css: string): Map<string, Map<string, string>> {
  const blocks = customPropertiesByBlock(css);
  return new Map([
    ["light", layer(blocks, BLOCKS.light)],
    ["dark (system)", layer(blocks, BLOCKS.light, BLOCKS.darkSystem)],
    ["dark (chosen)", layer(blocks, BLOCKS.light, BLOCKS.darkChosen)],
    ["print", layer(blocks, BLOCKS.light, BLOCKS.print)],
  ]);
}

/**
 * What is wrong with a standard token stylesheet's shape, one line each; empty when nothing
 * is. A block is missing; the two dark blocks differ (so system dark and a chosen dark theme
 * would drift apart); or a token is defined only inside a media or [data-theme] block.
 */
export function structureProblems(css: string): string[] {
  const blocks = customPropertiesByBlock(css);
  const problems: string[] = [];
  for (const [name, key] of Object.entries(BLOCKS)) {
    if (!blocks.has(key)) problems.push(`no ${name} block (${key})`);
  }
  const system = blocks.get(BLOCKS.darkSystem) ?? new Map<string, string>();
  const chosen = blocks.get(BLOCKS.darkChosen) ?? new Map<string, string>();
  for (const name of new Set([...system.keys(), ...chosen.keys()])) {
    if (system.get(name) !== chosen.get(name)) {
      problems.push(
        `--${name} differs between the dark blocks: ${system.get(name) ?? "(unset)"} under ` +
          `prefers-color-scheme, ${chosen.get(name) ?? "(unset)"} under [data-theme="dark"]`,
      );
    }
  }
  const light = blocks.get(BLOCKS.light) ?? new Map<string, string>();
  for (const key of [BLOCKS.darkSystem, BLOCKS.darkChosen, BLOCKS.print]) {
    for (const name of blocks.get(key)?.keys() ?? []) {
      if (!light.has(name)) problems.push(`--${name} is defined under ${key} but not on :root`);
    }
  }
  return problems;
}
