# Changelog

## 0.2.0

- `base`, and so every preset, throws when it loads if dependency-cruiser can't use the
  installed TypeScript, as with typescript 7.0. dependency-cruiser only warns about that,
  then skips every `.ts` and `.tsx` file and passes. Now the check
  fails, with the version found and the versions supported.

## 0.1.0

- First release: `base` (unresolvable imports and value cycles fail; `import type` is recorded
  as its own dependency type; `node_modules` is not followed but not excluded, so rules about
  packages can fire), `next-app` (`lib/domain` is pure, browser code imports `server/` only as
  types, `server/` never imports the UI) and `site` (`lib/` below the UI, components below
  routes).
