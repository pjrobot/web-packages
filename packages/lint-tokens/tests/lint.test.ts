import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { ConfigError, validateConfig } from "../src/config.js";
import { lintTokens } from "../src/lint.js";

/** A throwaway project. With `git`, it is a checkout, so .gitignore applies. */
function project(files: Record<string, string>, git = true): string {
  const root = mkdtempSync(join(tmpdir(), "lint-tokens-"));
  for (const [name, content] of Object.entries(files)) {
    mkdirSync(dirname(join(root, name)), { recursive: true });
    writeFileSync(join(root, name), content);
  }
  if (git) execFileSync("git", ["init", "-q"], { cwd: root });
  return root;
}

const where = (r: { file: string; line: number; column: number; rule: string; value: string }) =>
  `${r.file}:${r.line}:${r.column} ${r.rule} ${r.value}`;

describe("lintTokens", () => {
  const files = {
    "app/globals.css": ":root { --bg: #f6f5f1; }\n",
    "app/page.tsx":
      'export default () => (\n  <main className="p-2 bg-[#fff]">\n    <p style={{ color: "red" }} />\n  </main>\n);\n',
    "components/card.css": ".card {\n  border: 1px solid #ddd;\n}\n",
    "lib/math.ts": "export const add = (a: number, b: number) => a + b;\n",
    "node_modules/x/index.js": 'export const c = "#fff";\n',
    "dist/out.js": 'export const c = "#fff";\n',
    "notes.md": "#fff\n",
  };

  it("reports file:line:column for each raw value, skipping the token files", () => {
    const root = project(files);
    const result = lintTokens({ root, config: { tokenFiles: ["app/globals.css"] } });
    expect(result.findings.map(where)).toEqual([
      "app/page.tsx:2:24 tailwind-color bg-[#fff]",
      "app/page.tsx:3:25 color-named red",
      "components/card.css:2:21 color-hex #ddd",
    ]);
    expect(result.findings[0]?.message).toBe(
      "arbitrary colour bg-[#fff]: use a token utility such as bg-<token>",
    );
    // globals.css, page.tsx, card.css, math.ts. Not node_modules, dist or the Markdown.
    expect(result.filesScanned).toBe(3);
  });

  it("scans the token files too if nobody says which they are", () => {
    const root = project(files);
    const result = lintTokens({ root, config: {} });
    expect(result.findings.map((f) => f.file)).toContain("app/globals.css");
  });

  it("honours include and exclude", () => {
    const root = project(files);
    const result = lintTokens({
      root,
      config: { include: ["**/*.css"], exclude: ["components/**"], tokenFiles: [] },
    });
    expect(result.findings.map(where)).toEqual(["app/globals.css:1:15 color-hex #f6f5f1"]);
  });

  it("respects .gitignore in a checkout", () => {
    const root = project({ ...files, ".gitignore": "components/\n" });
    const result = lintTokens({ root, config: { tokenFiles: ["app/globals.css"] } });
    expect(result.findings.map((f) => f.file)).not.toContain("components/card.css");
  });

  it("walks the tree outside a checkout, still skipping node_modules and dist", () => {
    const root = project(files, false);
    const result = lintTokens({ root, config: { tokenFiles: ["app/globals.css"] } });
    expect(result.findings.map((f) => f.file)).toEqual([
      "app/page.tsx",
      "app/page.tsx",
      "components/card.css",
    ]);
  });

  it("accepts allowlisted findings, keeping the reason, and fails the rest", () => {
    const root = project(files);
    const result = lintTokens({
      root,
      config: {
        tokenFiles: ["app/globals.css"],
        allow: [
          { file: "app/page.tsx", value: "red", reason: "the error state predates the tokens" },
          { file: "components/*.css", rule: "color-hex", reason: "third-party widget skin" },
        ],
      },
    });
    expect(result.findings.map(where)).toEqual(["app/page.tsx:2:24 tailwind-color bg-[#fff]"]);
    expect(result.allowed.map((a) => `${a.file} ${a.value}: ${a.reason}`)).toEqual([
      "app/page.tsx red: the error state predates the tokens",
      "components/card.css #ddd: third-party widget skin",
    ]);
    expect(result.unusedAllows).toEqual([]);
  });

  it("reports an allowlist entry that no longer matches anything", () => {
    const root = project(files);
    const stale = { file: "app/page.tsx", value: "#123456", reason: "was in the old header" };
    const result = lintTokens({
      root,
      config: { tokenFiles: ["app/globals.css"], allow: [stale] },
    });
    expect(result.unusedAllows).toEqual([stale]);
  });

  it("checks only the files it is given, and then cannot call an entry unused", () => {
    const root = project(files);
    const result = lintTokens({
      root,
      files: ["components/card.css", "app/globals.css", "notes.md"],
      config: {
        tokenFiles: ["app/globals.css"],
        allow: [{ file: "app/page.tsx", value: "red", reason: "x" }],
      },
    });
    expect(result.findings.map(where)).toEqual(["components/card.css:2:21 color-hex #ddd"]);
    expect(result.unusedAllows).toEqual([]);
  });

  it("reports a file it cannot parse instead of skipping it silently", () => {
    const root = project({ "a.ts": 'const a = "#fff" +;;; {{{\n' });
    const [finding] = lintTokens({ root, config: {} }).findings;
    expect(finding?.rule).toBe("parse-error");
    expect(finding?.file).toBe("a.ts");
  });
});

describe("validateConfig", () => {
  it("accepts a full config", () => {
    const config = {
      $schema: "./node_modules/@peterramsay/lint-tokens/schema.json",
      include: ["app/**"],
      exclude: ["**/*.test.ts"],
      tokenFiles: ["app/globals.css"],
      rules: {
        "color-named": false,
        "tailwind-spacing": { allow: ["1px"] },
        "tailwind-font-size": { allow: ["11px"] },
        "tailwind-radius": { utilities: ["rounded"] },
      },
      allow: [{ file: "app/layout.tsx", value: "#fff", rule: "color-hex", reason: "meta tag" }],
    };
    expect(validateConfig(config)).toEqual({
      include: ["app/**"],
      exclude: ["**/*.test.ts"],
      tokenFiles: ["app/globals.css"],
      rules: {
        "color-named": false,
        "tailwind-spacing": { allow: ["1px"] },
        "tailwind-font-size": { allow: ["11px"] },
        "tailwind-radius": { utilities: ["rounded"] },
      },
      allow: [{ file: "app/layout.tsx", value: "#fff", rule: "color-hex", reason: "meta tag" }],
    });
  });

  it.each([
    [{ tokenfiles: [] }, /unknown key "tokenfiles"/],
    [{ include: "app/**" }, /include must be a list of strings/],
    [{ rules: { hex: false } }, /unknown rule "hex"/],
    [{ rules: { "color-hex": "off" } }, /must be true or false/],
    [{ rules: { "tailwind-spacing": { allowed: [] } } }, /unknown key "allowed"/],
    [{ rules: { "tailwind-radius": { allowed: [] } } }, /rules.tailwind-radius: unknown key/],
    [{ rules: { "color-hex": { allow: [] } } }, /must be true or false/],
    [{ allow: [{ file: "a.ts" }] }, /reason is required/],
    [{ allow: [{ file: "a.ts", reason: "  " }] }, /reason is required/],
    [{ allow: [{ value: "#fff", reason: "x" }] }, /file is required/],
    [{ allow: [{ file: "a.ts", reason: "x", rule: "hex" }] }, /unknown rule "hex"/],
    [[], /must be a JSON object/],
  ])("refuses %j", (config, message) => {
    expect(() => validateConfig(config)).toThrow(ConfigError);
    expect(() => validateConfig(config)).toThrow(message);
  });
});

describe("the CLI", () => {
  // The built CLI, as a consumer runs it: `pnpm test` builds first.
  const cli = fileURLToPath(new URL("../dist/cli.js", import.meta.url));
  const run = (cwd: string, ...args: string[]) =>
    spawnSync(process.execPath, [cli, ...args], {
      cwd,
      encoding: "utf8",
    });

  it("exits 1 and prints file:line:column findings", () => {
    const root = project({ "a.tsx": 'export const A = () => <b className="bg-[#fff]" />;\n' });
    const result = run(root);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain(
      "a.tsx:1:38  tailwind-color  arbitrary colour bg-[#fff]: use a token utility such as bg-<token>",
    );
    expect(result.stderr).toContain("lint-tokens: 1 raw design value in 1 files");
  });

  it("exits 0 on a clean tree", () => {
    const root = project({ "a.tsx": 'export const A = () => <b className="bg-accent p-2" />;\n' });
    const result = run(root);
    expect(result.status).toBe(0);
    expect(result.stdout).toContain("no raw design values");
  });

  it("reads lint-tokens.config.json and fails on an unused allow entry", () => {
    const root = project({
      "a.css": "a { color: #fff }\n",
      "lint-tokens.config.json": JSON.stringify({
        allow: [
          { file: "a.css", value: "#fff", reason: "x" },
          { file: "b.css", reason: "gone" },
        ],
      }),
    });
    const result = run(root, "--list-allowed");
    expect(result.status).toBe(1);
    expect(result.stdout).toContain("a.css:1:12  allowed  #fff: x");
    expect(result.stderr).toContain("unused-allow  b.css allows anything");
  });

  it("finds its config from --config, relative to that file", () => {
    const root = project({
      "web/a.css": "a { color: #fff }\n",
      "web/lint.json": JSON.stringify({ tokenFiles: ["a.css"] }),
    });
    expect(run(root, "--config", "web/lint.json").status).toBe(0);
  });

  it("exits 2 on a bad config or flag", () => {
    const root = project({ "lint-tokens.config.json": '{"allow":[{"file":"a.ts"}]}' });
    const bad = run(root);
    expect(bad.status).toBe(2);
    expect(bad.stderr).toMatch(/reason is required/);
    expect(run(root, "--nope").status).toBe(2);
    expect(run(root, "--format", "xml").status).toBe(2);
  });

  it("prints JSON", () => {
    const root = project({ "a.css": "a { color: #fff }\n" });
    const result = run(root, "--format", "json");
    expect(JSON.parse(result.stdout).findings).toHaveLength(1);
  });
});
