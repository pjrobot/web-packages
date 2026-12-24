// @ts-check

import { createRequire } from "node:module";
import { join } from "node:path";

import { getAvailableTranspilers } from "dependency-cruiser";

/** The app's typescript version, for the message; dependency-cruiser reports "-" for one it can't use. */
function installedTypeScript() {
  try {
    const require = createRequire(join(process.cwd(), "package.json"));
    return `typescript@${require("typescript/package.json").version}`;
  } catch {
    return "no typescript";
  }
}

/**
 * Throw unless dependency-cruiser can use the installed TypeScript.
 *
 * Without a TypeScript it supports, dependency-cruiser can't read .ts or .tsx files. It warns,
 * cruises the few JavaScript files left and exits 0, so the check passes while checking
 * almost nothing. typescript 7.0 is one such version: an app that moved to it kept a green
 * check that covered 2 of its modules. Every preset sets `tsPreCompilationDeps`, so every
 * preset needs TypeScript; failing here makes the check fail instead.
 *
 * @param {import("dependency-cruiser").IAvailableTranspiler[]} transpilers
 * @param {() => string} installed what to name as the installed version
 */
export function assertTypeScript(transpilers, installed = installedTypeScript) {
  const typescript = transpilers.find((t) => t.name === "typescript");
  if (typescript?.available) return;
  throw new Error(
    "@peterramsay/depcruise-config: dependency-cruiser can't use the installed TypeScript " +
      `(found ${installed()}; it supports ${typescript?.version ?? "typescript"}), ` +
      "so it would skip every .ts and .tsx file and pass. Install a supported typescript.",
  );
}

assertTypeScript(getAvailableTranspilers());

/**
 * The rules every app's layering check starts from, and the options that make them see what
 * they should. Extend it, or a preset built on it, from the app's .dependency-cruiser.mjs:
 *
 *   export default { extends: "@peterramsay/depcruise-config/next-app" };
 *
 * @type {import("dependency-cruiser").IConfiguration}
 */
export default {
  forbidden: [
    {
      name: "not-to-unresolvable",
      severity: "error",
      comment: "A module that can't be resolved is almost always a typo or a missing dependency.",
      from: {},
      to: { couldNotResolve: true },
    },
    {
      name: "no-circular",
      severity: "error",
      comment:
        "A cycle makes the layers meaningless, and breaks module initialisation order. A cycle " +
        "made only of `import type` is erased at build time, so it doesn't count.",
      from: {},
      to: { circular: true, dependencyTypesNot: ["type-only"] },
    },
  ],
  options: {
    // Records `import type` as its own dependency type, which rules can let through.
    tsPreCompilationDeps: "specify",
    doNotFollow: { path: "node_modules" },
    // Not node_modules: excluding it hides every npm import from the rules, not just the
    // packages' insides, so a rule against importing a package could never fire. doNotFollow
    // above already keeps the cruise out of it.
    exclude: { path: "(^|/)(\\.next|dist|out|drizzle|public)(/|$)" },
    // Resolves the `@/*` alias from tsconfig `paths`.
    tsConfig: { fileName: "tsconfig.json" },
    enhancedResolveOptions: {
      exportsFields: ["exports"],
      conditionNames: ["import", "node", "default"],
    },
  },
};
