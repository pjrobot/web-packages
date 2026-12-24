# Changelog

## 0.2.0

- `prepareTestDatabase({ url, policy, connect, migrate })`: a global setup's work before it
  seeds, in the order every app needs. Refuse any database but the test one before connecting;
  create it through the maintenance database (`postgres`) if the server doesn't have it; run the
  app's migrations; empty every table. Every connection it opens is closed, even when a step
  fails. Still no Postgres client or Playwright dependency: the app passes `connect` and
  `migrate`.

## 0.1.1

`repository` is back in the manifest, so the registry links the package to its repository.
No code change.

## 0.1.0

First release. An e2e database guard and table truncation, with the rule as a policy, so that
"port 5433 on a local host" and "the name contains test" both fit.
