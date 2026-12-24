import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, it } from "vitest";

const pkg = fileURLToPath(new URL("..", import.meta.url));
const depcruise = join(pkg, "node_modules", ".bin", "depcruise");
const roots: string[] = [];

afterAll(() => {
  for (const root of roots) rmSync(root, { recursive: true, force: true });
});

/**
 * A throwaway app that extends a preset by package name, as a consumer does, with fake react
 * and zod packages laid out the way pnpm lays them out (under node_modules/.pnpm).
 */
function app(preset: string, files: Record<string, string>): string {
  const root = mkdtempSync(join(tmpdir(), "depcruise-config-"));
  roots.push(root);
  const write = (path: string, content: string) => {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), content);
  };
  mkdirSync(join(root, "node_modules", "@peterramsay"), { recursive: true });
  symlinkSync(pkg, join(root, "node_modules", "@peterramsay", "depcruise-config"));
  for (const name of ["react", "zod"]) {
    const real = `node_modules/.pnpm/${name}@1.0.0/node_modules/${name}`;
    write(`${real}/package.json`, JSON.stringify({ name, version: "1.0.0", main: "index.js" }));
    write(`${real}/index.js`, "export const x = 1;\n");
    symlinkSync(join(root, real), join(root, "node_modules", name));
  }
  write(
    "tsconfig.json",
    JSON.stringify({
      compilerOptions: { baseUrl: ".", paths: { "@/*": ["./*"] }, module: "esnext" },
    }),
  );
  write(
    ".dependency-cruiser.mjs",
    `export default { extends: "@peterramsay/depcruise-config/${preset}" };\n`,
  );
  for (const [path, content] of Object.entries(files)) write(path, content);
  return root;
}

/** The rule names violated, as "rule: from → to". */
function violations(root: string, dirs: string[]): string[] {
  let out: string;
  try {
    out = execFileSync(
      depcruise,
      ["--config", ".dependency-cruiser.mjs", "--output-type", "json", ...dirs],
      { cwd: root, encoding: "utf8" },
    );
  } catch (error) {
    out = (error as { stdout: string }).stdout;
  }
  const result = JSON.parse(out) as {
    summary: { violations: { rule: { name: string }; from: string; to: string }[] };
  };
  return result.summary.violations
    .map(
      (v) =>
        `${v.rule.name}: ${v.from} → ${v.to.replace(/^node_modules\/\.pnpm\/([a-z]+)@.*$/, "$1")}`,
    )
    .sort();
}

describe("next-app", () => {
  it("passes an app that keeps its layers", () => {
    const root = app("next-app", {
      "lib/domain/money.ts": 'import { z } from "zod";\nexport const money = z;\n',
      "server/api/router.ts":
        'import { money } from "@/lib/domain/money";\nexport const r = money;\n',
      "lib/client/trpc.ts":
        'import type { r } from "@/server/api/router";\nexport type R = typeof r;\n',
      "components/home.tsx":
        'import { money } from "@/lib/domain/money";\nexport const h = money;\n',
    });
    expect(violations(root, ["lib", "server", "components"])).toEqual([]);
  });

  it("fails each broken layer, by rule", () => {
    const root = app("next-app", {
      "lib/domain/bad.ts":
        'import { readFileSync } from "node:fs";\nimport { x } from "react";\nimport { db } from "@/server/db";\nexport const b = [readFileSync, x, db];\n',
      "server/db.ts": "export const db = 1;\n",
      "server/bad.ts": 'import { h } from "@/components/home";\nexport const s = h;\n',
      "components/home.tsx": 'import { db } from "@/server/db";\nexport const h = db;\n',
    });
    expect(violations(root, ["lib", "server", "components"])).toEqual([
      "domain-is-pure: lib/domain/bad.ts → fs",
      "domain-is-pure: lib/domain/bad.ts → react",
      "domain-is-pure: lib/domain/bad.ts → server/db.ts",
      "no-server-in-the-browser: components/home.tsx → server/db.ts",
      "no-ui-in-the-server: server/bad.ts → components/home.tsx",
    ]);
  });
});

describe("site", () => {
  it("fails lib/ importing the UI, and a component importing a route", () => {
    const root = app("site", {
      "lib/site.ts": 'import { P } from "@/components/page";\nexport const s = P;\n',
      "components/page.tsx": 'import { L } from "@/app/layout";\nexport const P = L;\n',
      "app/layout.tsx": "export const L = 1;\n",
    });
    expect(violations(root, ["app", "components", "lib"])).toEqual([
      "components-are-below-routes: components/page.tsx → app/layout.tsx",
      "lib-is-below-the-ui: lib/site.ts → components/page.tsx",
    ]);
  });
});

describe("base", () => {
  it("fails a value cycle and an unresolvable import, and allows a type-only cycle", () => {
    const root = app("base", {
      "lib/a.ts": 'import { b } from "./b";\nexport const a = b;\n',
      "lib/b.ts": 'import { a } from "./a";\nexport const b = a;\n',
      "lib/c.ts": 'import type { D } from "./d";\nexport type C = D;\n',
      "lib/d.ts": 'import type { C } from "./c";\nexport type D = C;\n',
      "lib/e.ts": 'import { nope } from "./missing";\nexport const e = nope;\n',
    });
    expect(violations(root, ["lib"])).toEqual([
      // A cycle is reported once, at the edge where the cruise first closes it.
      "no-circular: lib/a.ts → lib/b.ts",
      "not-to-unresolvable: lib/e.ts → ./missing",
    ]);
  });
});

describe("assertTypeScript", () => {
  const range = ">=2.0.0 <7.0.0||>=7.1.0 <8.0.0";

  it("passes when dependency-cruiser can use the installed TypeScript", async () => {
    const { assertTypeScript } = await import("../base.mjs");
    expect(() =>
      assertTypeScript([
        { name: "typescript", version: range, available: true, currentVersion: "typescript@6.0.3" },
      ]),
    ).not.toThrow();
  });

  it("throws when it can't, as with typescript 7.0, naming what it supports", async () => {
    const { assertTypeScript } = await import("../base.mjs");
    expect(() =>
      assertTypeScript(
        [{ name: "typescript", version: range, available: false, currentVersion: "-" }],
        () => "typescript@7.0.2",
      ),
    ).toThrow(`found typescript@7.0.2; it supports ${range}`);
    expect(() => assertTypeScript([], () => "no typescript")).toThrow("found no typescript");
  });
});
