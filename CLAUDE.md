# CLAUDE.md

The shared npm packages for the web apps, published as `@peterramsay/*`. This file states
what is specific to this repo.

## Commands

pnpm comes from mise (`../workstations`), prek from this repo's `mise.toml`; Node ≥ 24.15.

```sh
pnpm install
pnpm hooks:install     # once per clone: prek installs the secret-scan hook
pnpm lint              # Biome, with this repo's own @peterramsay/biome-config
pnpm typecheck
pnpm test              # vitest in every package; lint-tokens builds first (its CLI test runs dist/)
pnpm build
pnpm release:plan      # which versions a merge would publish
pnpm --filter @peterramsay/lint-tokens test   # one package
```

## Invariants

- **The version in a package's `package.json` is its release.** Bump it, with a `CHANGELOG.md`
  entry, in the PR that changes what consumers get; CI publishes it on merge. Never publish
  from a workstation, and never reuse a version number (the registry refuses it anyway).
  README.md, "Releasing", has the detail.
- **Lifted code keeps its behaviour.** A package lifted from an app does what the app's copy
  did. A change of behaviour is a version bump with a CHANGELOG line, not a tidy-up.
- **No registry assumptions in package contents.** The registry is chosen at publish time
  (`scripts/publish.mjs`, `NPM_REGISTRY`), so the same packages go to more than one.
- **This repo is public: it names nothing private.** No host names, addresses, or names of
  projects that are not public, in files, commit messages or CI logs. Shared actions and hooks
  are loaded from their public GitHub addresses.
  `publishConfig` holds only `access: public`.
- **Packages are ESM, built by `tsc` with NodeNext resolution** (`tsconfig.package.json`), so a
  relative import needs its `.js` extension. They are run by Node directly in the apps' scripts
  and bundled by Next elsewhere; neither may need a TypeScript loader.
- **`lint-tokens` parses with Babel, not TypeScript.** TypeScript 7 has no JavaScript
  `createSourceFile`, and a lint that broke when an app moved to it would be worse than none.
- **`secret-scan.yml` calls the shared `secret-scan` action** at a tag, which Renovate bumps.

## Gotchas

- Biome treats any `biome.json` under the tree as a nested config, so the shared config is
  `packages/biome-config/shared.json`, not `biome.json`.
- In a consumer, `files.includes` entries are appended to the shared list. Starting the list
  with `"**"` again trips `noBiomeFirstException`.
- pnpm 11's `minimumReleaseAge` makes a fresh release uninstallable for a day; consumers that
  need it sooner list `@peterramsay/*` under `minimumReleaseAgeExclude`.
