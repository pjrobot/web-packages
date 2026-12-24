import { describe, expect, it } from "vitest";

import { checkContrast, contrastRatio, formatFailures, nonText, text } from "../src/index.js";

describe("contrastRatio", () => {
  it("is 21:1 for black on white, and 1:1 for a colour on itself, in #rgb or #rrggbb", () => {
    expect(contrastRatio("#000000", "#ffffff")).toBeCloseTo(21, 1);
    expect(contrastRatio("#000", "#FFF")).toBeCloseTo(21, 1);
    expect(contrastRatio("#2b59c3", "#2B59C3")).toBeCloseTo(1, 5);
  });

  it("matches a published pair: #767676 on white is the AA boundary, 4.54:1", () => {
    expect(contrastRatio("#767676", "#ffffff")).toBeCloseTo(4.54, 2);
  });

  it("refuses a value that isn't a hex colour, rather than guessing", () => {
    expect(() => contrastRatio("red", "#fff")).toThrow(/not a #rgb or #rrggbb colour/);
  });
});

describe("checkContrast", () => {
  const tokens = new Map([
    ["ink", "#1a1b1c"],
    ["bg", "#ffffff"],
    ["pale", "#949494"],
    ["mixed", "color-mix(in srgb, #000 50%, #fff)"],
  ]);

  it("passes a pair above its minimum, and fails one below it, saying by how much", () => {
    const failures = checkContrast("light", tokens, [
      text("ink", "bg", "body"),
      text("pale", "bg", "hint"),
      nonText("pale", "bg", "border"),
    ]);
    expect(failures.map((f) => `${f.pair.foreground}:${f.pair.minimum}`)).toEqual(["pale:4.5"]);
    expect(formatFailures(failures)).toMatch(
      /\[light\] --pale \(#949494\) on --bg \(#ffffff\): 3\.0\d:1, needs 4\.5:1 \(hint\)/,
    );
  });

  it("fails a token that is missing or not a hex colour, unless told to skip it", () => {
    const pairs = [text("mixed", "bg", "mixed"), text("absent", "bg", "absent")];
    expect(checkContrast("t", tokens, pairs).map((f) => f.ratio)).toEqual([0, 0]);
    expect(checkContrast("t", tokens, pairs, { unresolved: "skip" })).toEqual([]);
  });
});
