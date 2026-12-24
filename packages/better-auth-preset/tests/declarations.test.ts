import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import { it } from "vitest";

/**
 * A consumer that emits declarations must be able to export the guard. 0.1.0 failed such a
 * consumer with TS4023 because `HookContext` was not exported.
 */
it("lets a consumer emit declarations for an exported guard", () => {
  const dir = mkdtempSync(join(tmpdir(), "preset-decl-"));
  const src = resolve(import.meta.dirname, "../src/index.ts").replaceAll("\\", "/");
  writeFileSync(
    join(dir, "consumer.ts"),
    `import { refuseUserCreation } from "${src.replace(/\.ts$/, ".js")}";\nexport const hooks = { user: { create: { before: refuseUserCreation(["/admin/create-user"]) } } };\n`,
  );
  const tsc = resolve(import.meta.dirname, "../node_modules/typescript/bin/tsc");
  execFileSync(
    process.execPath,
    [
      tsc,
      "--ignoreConfig",
      "--declaration",
      "--emitDeclarationOnly",
      "--module",
      "nodenext",
      "--moduleResolution",
      "nodenext",
      "--skipLibCheck",
      "--outDir",
      join(dir, "out"),
      join(dir, "consumer.ts"),
    ],
    { stdio: "pipe" },
  );
}, 60_000);
