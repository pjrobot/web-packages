import { describe, expect, it } from "vitest";

import { detectOptions } from "../src/config.js";
import { languageOf, ParseError, scanCss, scanScript, scanSource } from "../src/scan.js";

const options = detectOptions({});

/** `rule value` for each finding, plus the text at its offsets, which must be the value. */
function found(text: string, file: string) {
  return scanSource(text, file, options).map((m) => {
    expect(text.slice(m.start, m.end)).toBe(m.value);
    return `${m.rule} ${m.value}`;
  });
}

describe("languageOf", () => {
  it.each([
    ["a.ts", "ts"],
    ["a.mts", "ts"],
    ["a.cts", "ts"],
    ["a.tsx", "tsx"],
    ["a.js", "js"],
    ["a.mjs", "js"],
    ["a.jsx", "jsx"],
    ["a.css", "css"],
    ["a.json", undefined],
    ["a.d.ts.map", undefined],
  ])("%s is %s", (file, language) => {
    expect(languageOf(file)).toBe(language);
  });
});

describe("CSS", () => {
  it("finds raw values in declarations", () => {
    const css = `.card {
  color: #fff;
  background: rgb(0 0 0 / 0.5);
  border: 1px solid black;
  --accent: tomato;
}`;
    expect(found(css, "a.css")).toEqual([
      "color-hex #fff",
      "color-function rgb(0 0 0 / 0.5)",
      "color-named black",
      "color-named tomato",
    ]);
  });

  it("uses tokens without complaint", () => {
    expect(found(".a { color: var(--fg); background: rgb(var(--bg) / 50%); }", "a.css")).toEqual(
      [],
    );
  });

  it("skips comments, selectors, strings, url() and media queries", () => {
    const css = `/* the #fff border from #123 */
#fab, a:hover { content: "#fff red"; mask: url(#abc); font-family: "Tomato Sans", serif; }
@media (prefers-color-scheme: dark) { .a { padding: 0 } }`;
    expect(found(css, "a.css")).toEqual([]);
  });

  it("does not take a non-colour property's word for a colour", () => {
    expect(found(".a { animation-name: tan; font-weight: bold; }", "a.css")).toEqual([]);
  });

  it("finds arbitrary Tailwind values in @apply", () => {
    expect(found(".btn { @apply px-[3px] bg-[#fff] text-sm; }", "a.css")).toEqual([
      "tailwind-spacing px-[3px]",
      "tailwind-color bg-[#fff]",
    ]);
  });

  it("finds a digits-only hex, since a stylesheet has no prose", () => {
    expect(scanCss("a { color: #333 }", options).map((m) => m.value)).toEqual(["#333"]);
  });
});

describe("TypeScript and JavaScript", () => {
  it("finds colours in strings and templates", () => {
    // biome-ignore lint/suspicious/noTemplateCurlyInString: the source under test has a template
    const ts = 'const a = "#fff";\nconst b = `0 0 2px ${a} rgba(0,0,0,0.5)`;\n';
    expect(found(ts, "a.ts")).toEqual(["color-hex #fff", "color-function rgba(0,0,0,0.5)"]);
  });

  it("finds arbitrary Tailwind classes in className", () => {
    const tsx =
      'export const A = () => <div className="flex bg-[#0b0b0c] p-[13px] hover:text-[rgb(1,2,3)]" />;';
    expect(found(tsx, "a.tsx")).toEqual([
      "tailwind-color bg-[#0b0b0c]",
      "tailwind-spacing p-[13px]",
      "tailwind-color text-[rgb(1,2,3)]",
    ]);
  });

  it("finds arbitrary font sizes and radii in className and @apply", () => {
    expect(
      found(
        'export const A = () => <b className="rounded-[2px] text-[11px] font-mono" />;',
        "a.tsx",
      ),
    ).toEqual(["tailwind-radius rounded-[2px]", "tailwind-font-size text-[11px]"]);
    expect(found(".tag { @apply rounded-t-[1px] text-[13px]; }", "a.css")).toEqual([
      "tailwind-radius rounded-t-[1px]",
      "tailwind-font-size text-[13px]",
    ]);
  });

  it("finds classes in cn() calls and conditionals", () => {
    const tsx =
      'export const A = ({ on }: { on: boolean }) => <a className={cn("p-2", on ? "bg-[#fff]" : "gap-[0.7rem]")} />;';
    expect(found(tsx, "a.tsx")).toEqual([
      "tailwind-color bg-[#fff]",
      "tailwind-spacing gap-[0.7rem]",
    ]);
  });

  it("finds a named colour as the value of a colour property or attribute", () => {
    const tsx = `export const A = () => (
  <>
    <div style={{ color: "red", backgroundColor: "white", border: "1px solid black" }} />
    <Spinner color="white" />
    <path fill={"black"} stroke={dark ? "white" : "black"} />
    <TextInput placeholderTextColor="gray" />
  </>
);`;
    expect(found(tsx, "a.tsx")).toEqual([
      "color-named red",
      "color-named white",
      "color-named black",
      "color-named white",
      "color-named black",
      "color-named white",
      "color-named black",
      "color-named gray",
    ]);
  });

  it("does not take a colour word elsewhere for a colour", () => {
    const tsx = `const tone = "red";
export const A = () => <Badge variant="green" label={dark ? "blue" : tone} title="Red alert" />;
const map = { red: 1, green: 2 };
const colorName = pick({ color: "red" }.color === "x" ? "a" : "b");`;
    expect(found(tsx, "a.tsx")).toEqual(["color-named red"]);
  });

  it("finds a named colour in a CSS-like string", () => {
    expect(found('const s = "color: red; padding: 2px";', "a.ts")).toEqual(["color-named red"]);
    expect(found("const s = css`\n  border: 1px solid #333;\n`;", "a.ts")).toEqual([
      "color-hex #333",
    ]);
  });

  it("finds a digits-only hex as a colour property's value or on its own", () => {
    expect(found('const a = { color: "#333" }; const b = "#000";', "a.ts")).toEqual([
      "color-hex #333",
      "color-hex #000",
    ]);
  });

  it("takes a digits-only hex in prose for an issue number", () => {
    expect(found('it("keeps the prose (the #145 fix)", () => {});', "a.test.ts")).toEqual([]);
  });

  it("ignores comments, JSX text, regular expressions, types and import paths", () => {
    const tsx = `// the #fff border, rgb(1 2 3)
/* bg-[#fff] */
import x from "./#fff";
import "./bg-[#fff].css";
type Tone = "#fff" | "red";
interface P { color: "red" }
const re = /#fff|rgb\\(1, 2, 3\\)/;
const lazy = import("./#abc");
const old = require("./#abc");
export const A = (p: P) => <p>Fixes #fff and rgb(1, 2, 3) in red</p>;`;
    expect(found(tsx, "a.tsx")).toEqual([]);
  });

  it("looks through as, satisfies and parentheses to the value", () => {
    expect(
      found(
        'const a = { color: ("red" as const) }; const b = { fill: "blue" satisfies string };',
        "a.ts",
      ),
    ).toEqual(["color-named red", "color-named blue"]);
  });

  it("checks enum values and computed keys, which exist at runtime", () => {
    expect(found('enum Tone { Brand = "#123abc" }\nconst o = { ["#fff"]: 1 };', "a.ts")).toEqual([
      "color-hex #123abc",
      "color-hex #fff",
    ]);
  });

  it("parses a generic arrow in a .ts file, which JSX would misread", () => {
    expect(found('const id = <T,>(x: T) => x; const c = "#fff";', "a.ts")).toEqual([
      "color-hex #fff",
    ]);
    expect(found('const id = <T>(x: T) => x; const c = "#fff";', "a.ts")).toEqual([
      "color-hex #fff",
    ]);
  });

  it("parses JSX in a .js file", () => {
    expect(found('export const A = () => <div className="bg-[#fff]" />;', "a.js")).toEqual([
      "tailwind-color bg-[#fff]",
    ]);
  });

  it("throws a ParseError with an offset for source it cannot parse", () => {
    expect(() => scanScript('const a = "#fff" +;;; {{{', "ts", options)).toThrow(ParseError);
  });

  it("skips a file with no candidate text without parsing it", () => {
    expect(scanSource("this is not valid typescript {{{", "a.ts", options)).toEqual([]);
  });
});
