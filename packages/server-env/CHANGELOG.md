# Changelog

## 0.4.0

- `database()` no longer has `DATABASE_CA_CERT`. A verifying `sslmode` needs the CA
  certificate in `DATABASE_URL` as `sslrootcert`, or `sslrootcert=system`. A `DATABASE_CA_CERT`
  still in the environment is ignored, and no longer satisfies a verifying mode. 0.3.0
  deprecated the variable, and `@peterramsay/pg-ssl`, which read it, is gone from this repo.

## 0.3.0

- `database()`: a verifying `sslmode` is satisfied by the CA certificate's path in the URL as
  `sslrootcert`, which postgres.js 4.1+ reads itself, or by `sslrootcert=system`. A named
  `sslrootcert` must be readable, reported against `DATABASE_URL` without printing the URL.
  The problem for a verifying mode with no certificate is now reported against `DATABASE_URL`,
  not `DATABASE_CA_CERT`.
- `DATABASE_CA_CERT` still works and is deprecated. It goes once the apps that set it have
  moved to `sslrootcert` and dropped `@peterramsay/pg-ssl`.

## 0.2.0

- `migrations()`: `MIGRATIONS_DIR`, `drizzle` unless set.
- `e2eFlag(name)`: a switch only the e2e suite sets, `"1"` or unset, parsed to a boolean;
  anything else fails by name.

## 0.1.0

First release. An app's environment schema as fragments: `database` and `auth`, joined by
`defineEnv`. `together` checks that variables which only make sense as a set are all present or
all absent, for any number of variables. `checkAtStartup` is the rule for `instrumentation.ts`:
exit in production, rethrow in development.

A value of only whitespace counts as unset, not only `""`, and every check runs even when a
field fails, so one start lists every problem.
