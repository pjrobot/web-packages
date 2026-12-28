import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, it } from "vitest";

// Through the tsc command, as a consumer uses the presets: TypeScript 7 has no JavaScript
// `createProgram` or `readConfigFile`.
const pkg = fileURLToPath(new URL("..", import.meta.url));
const tsc = join(pkg, "node_modules", ".bin", "tsc");
const roots: string[] = [];

afterAll(() => {
  for (const root of roots) rmSync(root, { recursive: true, force: true });
});

/** A preset's options as tsc resolves them, `extends` included. Throws if tsc refuses any. */
function load(preset: string): Record<string, unknown> {
  const out = execFileSync(tsc, ["--showConfig", "-p", join(pkg, preset)], { encoding: "utf8" });
  return JSON.parse(out).compilerOptions;
}

/** The error codes tsc reports for one source file in a throwaway project on a preset. */
function diagnostics(preset: string, source: string): string[] {
  const root = mkdtempSync(join(tmpdir(), "tsconfig-"));
  roots.push(root);
  writeFileSync(join(root, "sample.ts"), source);
  writeFileSync(
    join(root, "tsconfig.json"),
    JSON.stringify({
      extends: join(pkg, preset),
      compilerOptions: { noEmit: true, types: [] },
      files: ["sample.ts"],
    }),
  );
  try {
    execFileSync(tsc, ["-p", root, "--pretty", "false"], { encoding: "utf8" });
    return [];
  } catch (error) {
    const out = (error as { stdout?: string }).stdout ?? "";
    const codes = [...out.matchAll(/error (TS\d+):/g)].map((match) => String(match[1]));
    // tsc failed without reporting an error: it did not run, which is not a clean compile.
    if (codes.length === 0) throw error;
    return codes;
  }
}

describe("base.json", () => {
  it("is strict, with noUncheckedIndexedAccess", () => {
    const options = load("base.json");
    expect(options.strict).toBe(true);
    expect(options.noUncheckedIndexedAccess).toBe(true);
    expect(options.isolatedModules).toBe(true);
    expect(options.moduleResolution).toBe("bundler");
  });

  it("leaves the two stricter options off", () => {
    const options = load("base.json");
    expect(options.exactOptionalPropertyTypes).toBeUndefined();
    expect(options.verbatimModuleSyntax).toBeUndefined();
  });

  it("types an indexed read as possibly undefined", () => {
    expect(diagnostics("base.json", "const xs: number[] = []; const n: number = xs[0];")).toEqual([
      "TS2322",
    ]);
  });
});

describe("strict.json", () => {
  it("is base.json plus exactOptionalPropertyTypes and verbatimModuleSyntax", () => {
    const base = load("base.json");
    const strict = load("strict.json");
    const { exactOptionalPropertyTypes, verbatimModuleSyntax, ...rest } = strict;
    expect(exactOptionalPropertyTypes).toBe(true);
    expect(verbatimModuleSyntax).toBe(true);
    expect(rest).toEqual(base);
  });

  it("refuses undefined for an optional property, where base accepts it", () => {
    const source = "const o: { a?: number } = { a: undefined }; export { o };";
    expect(diagnostics("base.json", source)).toEqual([]);
    expect(diagnostics("strict.json", source)).toEqual(["TS2375"]);
  });
});

describe("next.json", () => {
  it("is strict.json plus the options every Next app repeats", () => {
    const strict = load("strict.json");
    const next = load("next.json");
    const { lib, jsx, noEmit, incremental, allowJs, plugins, ...rest } = next;
    expect(lib).toEqual(["es2023", "dom", "dom.iterable"]);
    expect(jsx).toBe("react-jsx");
    expect(noEmit).toBe(true);
    expect(incremental).toBe(true);
    expect(allowJs).toBe(false);
    expect(plugins).toEqual([{ name: "next" }]);
    const { lib: _strictLib, ...strictRest } = strict;
    expect(rest).toEqual(strictRest);
  });

  it("keeps the strict checks", () => {
    const source = "const o: { a?: number } = { a: undefined }; export { o };";
    expect(diagnostics("next.json", source)).toEqual(["TS2375"]);
  });

  it("sets nothing that resolves relative to this file", () => {
    const next = load("next.json");
    expect(next.paths).toBeUndefined();
    expect(next.baseUrl).toBeUndefined();
    expect(next.rootDir).toBeUndefined();
  });
});
