# @peterramsay/server-env

Check a web app's environment once, at start-up, so a missing or misspelt variable stops the
process with its name. Without a check it would crash on first use, or a development default
would quietly be used in production.

```ts
// server/env.ts
import { auth, database, defineEnv, e2eFlag, migrations, together } from "@peterramsay/server-env";
import { z } from "zod";

export const env = defineEnv(({ production }) => [
  database({ production, localUrl: "postgres://app:app@localhost:5442/app" }),
  migrations(),
  auth({ production }),
  e2eFlag("APP_E2E"),
  together("GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET"),
  { shape: { APP_TIME_ZONE: z.string().default("Europe/London") } },
]);
```

```ts
// instrumentation.ts
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { checkAtStartup } = await import("@peterramsay/server-env");
  await checkAtStartup(async () => (await import("./server/env")).env.get());
}
```

A migrate script that runs before the server parses the same environment first, so a bad
value stops the container before any migration is applied:

```ts
const { DATABASE_URL } = env.parse();
```

Then read values with `env.get()` instead of `process.env`. `zod` 4 is a peer dependency.

## What you get

- **`defineEnv(build)`** joins fragments into `{ parse(source?), get() }`. `build` is told
  whether `NODE_ENV` is `production`, so a fragment can give local defaults only outside it.
  - `parse` throws an `EnvError` whose message lists every problem as `NAME: what is wrong`,
    and never prints a value. `error.problems` has the same list as data.
  - Every field and every check runs, so one start shows everything that needs fixing.
  - An empty or whitespace-only value counts as unset.
  - `get()` parses `process.env` once and keeps the result. It is lazy, so `next build`
    never triggers it.
- **`database({ production, localUrl })`**:
  - `DATABASE_URL` must be a postgres:// URL. It is required in production and defaults to
    `localUrl` elsewhere.
  - A `sslmode` of `verify-ca` or `verify-full` needs the CA certificate: its path in the URL
    as `sslrootcert`, which postgres.js 4.1+ reads, or `sslrootcert=system` for the system's
    CAs. A named certificate must be readable, since postgres.js reads it when the client is
    created.
- **`auth({ production })`**, for better-auth:
  - `BETTER_AUTH_SECRET` (32+ characters) and `BETTER_AUTH_URL` (an http(s) URL) are
    required in production.
  - `BETTER_AUTH_TRUSTED_ORIGINS` is a comma-separated list, parsed to an array.
- **`migrations()`**: `MIGRATIONS_DIR`, where the migrate script finds the SQL; `drizzle`
  unless set.
- **`e2eFlag(name)`**: a switch only the e2e suite's Playwright config sets, such as
  `APP_E2E`. `"1"` or unset, parsed to a boolean; anything else fails by name, so a typo can't
  half-enable it. Use it for what a test run can't live with (better-auth's sign-in rate
  limit), and nothing else.
- **`together(...names)`**: all set, or none, for an OAuth client's id and secret, or a
  tenant, id and secret. Each missing one is named. The variables are not added to the
  parsed type; declare them in a `shape` if the app reads them from `env.get()`.
- **`requiredInProduction(production, schema)`**: `schema` in production, optional elsewhere.
- **`checkAtStartup(check)`**, for `register()`:
  - In production it prints the error and exits 1, whatever the error. If `register()` only
    throws, Next logs it, stays up and answers every request with a 500.
  - In development it rethrows, for Next's code frame.
