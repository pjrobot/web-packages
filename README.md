<p align="center">
  <img src="assets/icon.png" width="160" alt="">
</p>

<h1 align="center">
  <picture>
    <source media="(prefers-color-scheme: light)"
            srcset="assets/title-light.svg">
    <img src="assets/title-dark.svg"
         height="48" alt="web-packages">
  </picture>
</h1>

Code that several web apps share, as versioned npm packages instead of copies. One pnpm
workspace, one folder per package under `packages/`, each released on its own semver.

| Package                                                          | What                                                                                                                                        |
| ---------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| [`@peterramsay/biome-config`](packages/biome-config)             | The shared Biome config                                                                                                                     |
| [`@peterramsay/tsconfig`](packages/tsconfig)                     | `base.json`, `strict.json` and `next.json` compiler options                                                                                 |
| [`@peterramsay/user-cli`](packages/user-cli)                     | Read a new password for an account script: prompt twice without echo, or an env var, never an argument                                      |
| [`@peterramsay/better-auth-preset`](packages/better-auth-preset) | The better-auth options every app shares: sign-up closed everywhere, a required cookie prefix, database-made ids, the e2e rate-limit switch |
| [`@peterramsay/playwright-test-db`](packages/playwright-test-db) | Refuse any e2e database but the test one, and empty it                                                                                      |
| [`@peterramsay/server-env`](packages/server-env)                 | Check the environment once at start-up with zod: every bad variable named, local defaults only outside production, exit in production       |
| [`@peterramsay/lint-tokens`](packages/lint-tokens)               | Fail on raw colours and arbitrary Tailwind colour, spacing, font-size and radius values outside the token files                             |
| [`@peterramsay/depcruise-config`](packages/depcruise-config)     | dependency-cruiser presets: `base`, and the layering of a Next.js app (`next-app`) and of a public site (`site`)                            |
| [`@peterramsay/theme-contrast`](packages/theme-contrast)         | WCAG 2.2 contrast for colour tokens: read the themes out of a token stylesheet and check an app's pairs                                     |
| [`@peterramsay/auth-users`](packages/auth-users)                 | Create a password login and reset a forgotten password through better-auth's context, with sign-up closed                                   |
| [`@peterramsay/fake-oauth`](packages/fake-oauth)                 | Stand-ins for Google's and Microsoft's OAuth for an e2e suite, a `fetch` preload for the app server and a Playwright route for the browser  |
| [`@peterramsay/sign-in-buttons`](packages/sign-in-buttons)       | The wording and layout for an app's own Google and Microsoft sign-in buttons, and a command that fetches each provider's logo into the app  |

## Using a package

The packages are on npm under the `@peterramsay` scope, so they install as usual:
`pnpm add @peterramsay/server-env`. A new app's `tsconfig.json` extends
`@peterramsay/tsconfig/strict.json`; `base.json` is for an app that has not taken on
`exactOptionalPropertyTypes` and `verbatimModuleSyntax` yet.

## Releasing

A release is a version bump merged to `main`. There is no release command and no tag to push.

1. In the PR that changes a package, bump its `version` in `packages/<name>/package.json`
   following semver (patch for a fix, minor for something new, major for a break; while a
   package is `0.x`, a break is a minor) and add an entry at the top of its `CHANGELOG.md`.
2. CI's `verify` job ends with `node scripts/publish.mjs --dry-run`, which prints each
   package's version and whether a merge would publish it. Check it says what you meant.
3. On the push to `main`, the `publish` job runs `scripts/publish.mjs`, which publishes every
   package whose version is not in the registry yet and skips the rest. Nothing is ever
   republished, so a merge that bumps nothing publishes nothing, and re-running a job is safe.

A change that should not reach consumers (tests, docs, CI) needs no bump.

Why not Changesets: its release PRs need a bot that can push, and its action is GitHub-only.
With independent versions and one maintainer, "the version in `package.json` is the release"
is the whole mechanism, and the registry is the record of what shipped.

The registry is chosen when publishing: `scripts/publish.mjs` publishes to npmjs.com unless
`NPM_REGISTRY` names another registry. Nothing in the packages is specific to a registry;
`publishConfig` only sets `access: public`.

Publishing to npmjs.com is `.github/workflows/publish.yml`, which runs on GitHub on every push
to `main`. It uses npm's [trusted publishing](https://docs.npmjs.com/trusted-publishers): npm
accepts that workflow in this repository as each package's publisher, so no npm token is
stored, and every version carries a provenance attestation.

### A new package's first version

npm can only name a trusted publisher for a package that already exists, so a new package's
first version is published with a token:

1. On npmjs.com, create a granular access token that may read and write packages in the
   `@peterramsay` scope, with the shortest expiry offered.
2. Store it as the repository secret `NPM_TOKEN` on GitHub, and run the workflow (or merge the
   PR that adds the package).
3. In the new package's settings on npmjs.com, add a trusted publisher: GitHub Actions, this
   repository, workflow filename `publish.yml`, no environment. Then set its publishing access
   to "Require two-factor authentication and disallow tokens".
4. Delete the `NPM_TOKEN` secret and revoke the token.

A trusted publisher must be used within two days of being added, or npm drops it, so add it
when a version bump is about to merge, or bump the package's patch version to prove it.

## Developing

```sh
pnpm install
pnpm hooks:install     # once per clone: the secret-scan pre-commit hook (prek, from mise.toml)
pnpm check             # lint, typecheck, test
pnpm build             # tsc into each package's dist/
pnpm release:plan      # what a merge would publish
```

See [`CLAUDE.md`](CLAUDE.md) for the conventions.

## Git hooks and secret scanning

The pre-commit hook comes from [pjrobot/hooks](https://github.com/pjrobot/hooks),
pinned at a release tag in `.pre-commit-config.yaml`. prek installs it (`pnpm hooks:install`);
prek itself comes from `mise.toml`, and the hook runs the workstation's Betterleaks 1.x.
Renovate bumps both pins.

`.forgejo/workflows/secret-scan.yml` calls the `secret-scan` action from
[pjrobot/actions](https://github.com/pjrobot/actions) at a release tag,
and Renovate bumps the tag.
