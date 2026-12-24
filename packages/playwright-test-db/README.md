# @peterramsay/playwright-test-db

Keeps an end-to-end suite on its own disposable database. The guard runs before any connection
is opened and refuses every database that does not match the policy; `emptyDatabase` then
truncates it. Nothing here depends on Playwright or on a Postgres client.

```ts
// e2e/support/database.ts
import { assertTestDatabase, testDatabaseUrl } from "@peterramsay/playwright-test-db";

export const E2E_DATABASE_URL = testDatabaseUrl("postgres://app:app@localhost:5433/app");
export const TEST_DATABASE = {
  ports: ["5433"],
  hosts: ["localhost", "127.0.0.1", "db-test"],
  hint: "Unset DATABASE_URL to use the default.",
};

// e2e/global-setup.ts
import { emptyDatabase } from "@peterramsay/playwright-test-db";

export default async function globalSetup() {
  assertTestDatabase(E2E_DATABASE_URL, TEST_DATABASE);
  const db = createDatabase(E2E_DATABASE_URL);
  await migrate(db, { migrationsFolder });
  await emptyDatabase((statement) => db.execute(sql.raw(statement)));
}
```

Call `assertTestDatabase` from every module that opens a connection, not only the global setup:
a Playwright worker imports support modules without having run it.

## Preparing the database in one call

`prepareTestDatabase` does a global setup's whole job before it seeds, in order: the guard
(before any connection), creating the database through the server's `postgres` database if it
doesn't exist yet, the app's migrations, then `emptyDatabase`. Every connection it opens is
closed, even when a step fails. The app passes how to connect and how to migrate, so the package
still depends on neither a Postgres client nor Playwright.

```ts
// e2e/global-setup.ts, with postgres.js and drizzle
import { prepareTestDatabase } from "@peterramsay/playwright-test-db";

const connect = (url: string) => {
  const client = postgres(url, { max: 1, onnotice: () => {} });
  return { query: (s: string) => client.unsafe(s), close: () => client.end() };
};

export default async function globalSetup() {
  await prepareTestDatabase({
    url: E2E_DATABASE_URL,
    policy: { databaseName: /_test$/ },
    connect,
    migrate: async (url) => {
      const client = postgres(url, { max: 1, onnotice: () => {} });
      try {
        await migrate(drizzle(client), { migrationsFolder: resolve("drizzle") });
      } finally {
        await client.end();
      }
    },
  });
  // ...then seed.
}
```

`maintenanceDatabase` names another database to connect to while creating the test one, and
`empty` is passed on to `emptyDatabase`.

## Policies

Every condition given must hold, and a policy with none is refused.

| Field          | Example                                 | Rule                                                                                                          |
| -------------- | --------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| `ports`        | `["5433"]`                              | Only the test container listens on 5433; development is on 5432. A URL with no port counts as 5432.           |
| `hosts`        | `["localhost", "127.0.0.1", "db-test"]` | This machine or CI's service container, never a server elsewhere.                                             |
| `databaseName` | `/test/`                                | The name contains "test", for a test database that shares a server, and so a host and port, with another one. |
| `hint`         |                                         | Appended to the refusal, to say how to fix it.                                                                |

The refusal names the host, port and database it refused, never the credentials.

`emptyDatabase(query, { schema = "public", keep = ["spatial_ref_sys"] })` truncates every
table in the schema except `keep` in one `truncate … restart identity cascade`. `query` runs
one statement and returns its rows: `(s) => db.execute(sql.raw(s))` with drizzle,
`(s) => client.unsafe(s)` with postgres.js.
