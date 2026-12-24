import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import {
  BLOCKS,
  checkContrast,
  customPropertiesByBlock,
  layer,
  nonText,
  standardThemes,
  structureProblems,
  text,
} from "../src/index.js";

/** A token stylesheet of the standard shape, as a real example. */
const template = readFileSync(new URL("./fixtures/globals.css", import.meta.url), "utf8");

describe("customPropertiesByBlock", () => {
  it("keys properties by their at-rules and selector, skipping comments and other declarations", () => {
    const blocks = customPropertiesByBlock(`
      /* --ignored: #000; */
      :root { --bg: #FFF; color: red; }
      @media (prefers-color-scheme: dark) {
        :root:not([data-theme="light"]) { --bg: #111; }
      }
    `);
    expect(Object.fromEntries(blocks.get(":root") ?? [])).toEqual({ bg: "#fff" });
    expect(
      blocks.get('@media (prefers-color-scheme: dark) > :root:not([data-theme="light"])'),
    ).toEqual(new Map([["bg", "#111"]]));
  });
});

describe("layer", () => {
  const blocks = customPropertiesByBlock(`
    :root { --bg: #fff; --surface: var(--bg); --ring: var(--accent); --accent: #2b59c3;
            --loop-a: var(--loop-b); --loop-b: var(--loop-a); --gone: var(--nowhere); }
    .dark { --bg: #111; }
  `);

  it("lays later blocks over earlier ones and follows var() chains", () => {
    const light = layer(blocks, ":root");
    expect(light.get("surface")).toBe("#fff");
    expect(light.get("ring")).toBe("#2b59c3");
    expect(layer(blocks, ":root", ".dark").get("surface")).toBe("#111");
  });

  it("leaves a cycle or a missing reference as its var(), so a check reports it", () => {
    const light = layer(blocks, ":root");
    expect(light.get("gone")).toBe("var(--nowhere)");
    expect(light.get("loop-a")).toMatch(/^var\(/);
  });
});

describe("the example stylesheet", () => {
  it("has the standard shape", () => {
    expect(structureProblems(template)).toEqual([]);
  });

  it("gives four themes, each with every light token", () => {
    const themes = standardThemes(template);
    expect([...themes.keys()]).toEqual(["light", "dark (system)", "dark (chosen)", "print"]);
    const light = themes.get("light") ?? new Map();
    for (const [, tokens] of themes)
      expect([...tokens.keys()].sort()).toEqual([...light.keys()].sort());
    expect(themes.get("dark (system)")?.get("bg")).toBe("#131415");
    expect(themes.get("print")?.get("bg")).toBe("#ffffff");
  });

  it("passes its own pairs in every theme", () => {
    const pairs = [
      text("ink", "bg", "body"),
      text("muted", "surface", "hints"),
      text("accent-ink", "accent", "primary button"),
      nonText("ring", "bg", "focus"),
    ];
    for (const [name, tokens] of standardThemes(template)) {
      expect(checkContrast(name, tokens, pairs)).toEqual([]);
    }
  });
});

describe("structureProblems", () => {
  it("names a missing block, a drift between the dark blocks, and a token defined only in one", () => {
    const broken = template
      .replace(/(:root\[data-theme="dark"\] \{[^}]*?--ink-2: )#c6c8cc/, "$1#c6c8cd")
      .replace(/@media print \{[\s\S]*?\n\}\n/, "")
      .replace(':root[data-theme="dark"] {', ':root[data-theme="dark"] {\n  --only-dark: #000;');
    const problems = structureProblems(broken);
    expect(problems).toContain(`no print block (${BLOCKS.print})`);
    expect(problems.some((p) => p.startsWith("--ink-2 differs between the dark blocks"))).toBe(
      true,
    );
    expect(problems).toContain(
      `--only-dark is defined under ${BLOCKS.darkChosen} but not on :root`,
    );
  });
});
