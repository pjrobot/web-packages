import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

const packageDir = fileURLToPath(new URL("..", import.meta.url));
const config = JSON.parse(readFileSync(join(packageDir, "shared.json"), "utf8"));
const biome = join(
  dirname(createRequire(import.meta.url).resolve("@biomejs/biome/package.json")),
  "bin",
  "biome",
);

describe("shared.json", () => {
  it("states the formatting rules", () => {
    expect(config.formatter).toMatchObject({
      indentStyle: "space",
      indentWidth: 2,
      lineWidth: 100,
    });
    expect(config.javascript.formatter).toEqual({
      quoteStyle: "double",
      trailingCommas: "all",
      semicolons: "always",
    });
    expect(config.linter.rules.preset).toBe("recommended");
    expect(config.assist.actions.source.organizeImports).toBe("on");
  });

  it("is not a root config, so a consumer's own biome.json stays the root", () => {
    expect(config.root).toBeUndefined();
  });

  it("excludes CSS and both migration folder names", () => {
    expect(config.files.includes).toEqual(
      expect.arrayContaining(["!**/*.css", "!**/migrations", "!**/drizzle"]),
    );
  });
});

/** A throwaway consumer that installs this package the way pnpm would, by a symlink. */
function consumer(biomeJson: object, files: Record<string, string>): string {
  const root = mkdtempSync(join(tmpdir(), "biome-config-"));
  mkdirSync(join(root, "node_modules", "@peterramsay"), { recursive: true });
  symlinkSync(packageDir, join(root, "node_modules", "@peterramsay", "biome-config"));
  writeFileSync(join(root, "biome.json"), `${JSON.stringify(biomeJson, null, 2)}\n`);
  writeFileSync(join(root, ".gitignore"), "node_modules\n");
  for (const [name, content] of Object.entries(files)) {
    mkdirSync(dirname(join(root, name)), { recursive: true });
    writeFileSync(join(root, name), content);
  }
  execFileSync("git", ["init", "-q"], { cwd: root });
  // Biome checks its own config file too; print it the way Biome would.
  execFileSync(biome, ["format", "--write", "biome.json"], { cwd: root, stdio: "pipe" });
  return root;
}

function check(root: string): { status: number; output: string } {
  try {
    const output = execFileSync(biome, ["check", "--reporter=summary", "."], {
      cwd: root,
      encoding: "utf8",
      stdio: "pipe",
    });
    return { status: 0, output };
  } catch (error) {
    const e = error as { status: number; stdout: string; stderr: string };
    return { status: e.status, output: e.stdout + e.stderr };
  }
}

describe("extending it", () => {
  const formatted =
    'import { b } from "./b";\nimport { a } from "./a";\n\nexport const x = { a, b };\n';

  it("passes code written to the rules, and skips CSS and migrations", () => {
    const root = consumer(
      { root: true, extends: ["@peterramsay/biome-config"] },
      {
        "src/a.ts": 'export const a = "a";\n',
        "src/b.ts": 'export const b = "b";\n',
        "src/x.ts":
          'import { a } from "./a";\nimport { b } from "./b";\n\nexport const x = { a, b };\n',
        "app/globals.css": "a{color:red}",
        "migrations/0000.ts": "export const   messy = 'single'",
        "drizzle/0000.ts": "export const   messy = 'single'",
      },
    );
    expect(check(root)).toEqual({ status: 0, output: expect.any(String) });
  });

  it("fails single quotes, a missing semicolon and unsorted imports", () => {
    const root = consumer(
      { root: true, extends: ["@peterramsay/biome-config"] },
      {
        "src/a.ts": "export const a = 'a'\n",
        "src/b.ts": 'export const b = "b";\n',
        "src/x.ts": formatted,
      },
    );
    const result = check(root);
    expect(result.status).toBe(1);
    expect(result.output).toMatch(/format/i);
    expect(result.output).toMatch(/organizeImports/);
  });

  it("adds a consumer's own excludes to the shared ones rather than replacing them", () => {
    const root = consumer(
      { root: true, extends: ["@peterramsay/biome-config"], files: { includes: ["!legacy"] } },
      {
        "src/a.ts": 'export const a = "a";\n',
        "legacy/old.ts": "export const   messy = 'single'",
        "migrations/0000.ts": "export const   messy = 'single'",
      },
    );
    expect(check(root)).toEqual({ status: 0, output: expect.any(String) });
  });
});
