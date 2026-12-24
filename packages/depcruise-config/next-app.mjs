// @ts-check

/**
 * The layering of a Next.js app that keeps its pure logic in lib/domain/ and its server half in
 * server/, on top of base:
 *
 *   lib/domain/              pure: imports only itself (and zod). No I/O, no React, no server.
 *   components/, lib/client/ run in the browser: never import server/, except `import type`
 *                            (lib/client/trpc.ts takes AppRouter's type from server/api/router).
 *   server/                  never imports the UI: app/, components/, lib/client/.
 *
 * @type {import("dependency-cruiser").IConfiguration}
 */
export default {
  extends: "./base.mjs",
  forbidden: [
    {
      name: "domain-is-pure",
      severity: "error",
      comment:
        "lib/domain holds the app's rules and is unit-tested without a database or a browser, " +
        "so it imports nothing but itself and zod. Move I/O to server/ and React to components/.",
      from: { path: "^lib/domain/" },
      to: {
        // pnpm resolves zod under node_modules/.pnpm/zod@<version>/node_modules/zod/.
        pathNot: ["^lib/domain/", "(^|/)node_modules/zod/"],
        dependencyTypesNot: ["type-only"],
      },
    },
    {
      name: "no-server-in-the-browser",
      severity: "error",
      comment:
        "components/ and lib/client/ are bundled for the browser. Importing server/ would ship " +
        "server code (and the database driver) to it. A type import is fine; it is erased.",
      from: { path: "^(components|lib/client)/" },
      to: { path: "^server/", dependencyTypesNot: ["type-only"] },
    },
    {
      name: "no-ui-in-the-server",
      severity: "error",
      comment: "server/ is the data layer. It knows nothing about pages or components.",
      from: { path: "^server/" },
      to: { path: "^(app|components|lib/client)/" },
    },
  ],
};
