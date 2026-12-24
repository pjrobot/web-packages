import { fileURLToPath } from "node:url";

import ts from "typescript";
import { describe, expect, it } from "vitest";

const here = fileURLToPath(new URL("..", import.meta.url));

function load(preset: string): ts.CompilerOptions {
  const path = `${here}${preset}`;
  const { config, error } = ts.readConfigFile(path, ts.sys.readFile);
  if (error) throw new Error(ts.flattenDiagnosticMessageText(error.messageText, "\n"));
  const parsed = ts.parseJsonConfigFileContent(config, ts.sys, here, undefined, path);
  expect(parsed.errors.filter((d) => d.code !== 18003)).toEqual([]);
  return parsed.options;
}

function diagnostics(preset: string, source: string): string[] {
  const options = { ...load(preset), noEmit: true, types: [] };
  const host = ts.createCompilerHost(options);
  const file = "/virtual/sample.ts";
  const original = host.getSourceFile;
  host.getSourceFile = (name, version) =>
    name === file ? ts.createSourceFile(name, source, version) : original(name, version);
  host.fileExists = (
    (exists) => (name: string) =>
      name === file || exists(name)
  )(host.fileExists);
  const program = ts.createProgram([file], options, host);
  return ts
    .getPreEmitDiagnostics(program)
    .filter((d) => d.file?.fileName === file)
    .map((d) => `TS${d.code}`);
}

describe("base.json", () => {
  it("is strict, with noUncheckedIndexedAccess", () => {
    const options = load("base.json");
    expect(options.strict).toBe(true);
    expect(options.noUncheckedIndexedAccess).toBe(true);
    expect(options.isolatedModules).toBe(true);
    expect(options.moduleResolution).toBe(ts.ModuleResolutionKind.Bundler);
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
    const { exactOptionalPropertyTypes, verbatimModuleSyntax, configFilePath, ...rest } = strict;
    expect(exactOptionalPropertyTypes).toBe(true);
    expect(verbatimModuleSyntax).toBe(true);
    expect(rest).toEqual({ ...base, configFilePath: undefined });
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
    const { lib, jsx, noEmit, incremental, allowJs, plugins, configFilePath, ...rest } = next;
    expect(lib).toEqual(["lib.es2023.d.ts", "lib.dom.d.ts", "lib.dom.iterable.d.ts"]);
    expect(jsx).toBe(ts.JsxEmit.ReactJSX);
    expect(noEmit).toBe(true);
    expect(incremental).toBe(true);
    expect(allowJs).toBe(false);
    expect(plugins).toEqual([{ name: "next" }]);
    const { lib: _strictLib, configFilePath: _strictPath, ...strictRest } = strict;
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
