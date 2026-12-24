// @ts-check

/**
 * The layering of a public site with no server half, on top of base:
 *
 *   lib/          data, content loaders and helpers: never imports components/ or app/.
 *   components/   never imports app/ (routes compose components, not the other way round).
 *
 * @type {import("dependency-cruiser").IConfiguration}
 */
export default {
  extends: "./base.mjs",
  forbidden: [
    {
      name: "lib-is-below-the-ui",
      severity: "error",
      comment: "lib/ is what pages and components are built from. It knows nothing about them.",
      from: { path: "^lib/" },
      to: { path: "^(app|components)/" },
    },
    {
      name: "components-are-below-routes",
      severity: "error",
      comment: "Routes compose components; a component that imports a route inverts that.",
      from: { path: "^components/" },
      to: { path: "^app/" },
    },
  ],
};
