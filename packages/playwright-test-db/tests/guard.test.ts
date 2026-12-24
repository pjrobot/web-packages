import { describe, expect, it } from "vitest";

import {
  assertTestDatabase,
  emptyDatabase,
  testDatabaseProblem,
  testDatabaseUrl,
} from "../src/index.js";

/** Port 5433 on this machine or CI's service container. */
const localPort5433 = {
  ports: ["5433"],
  hosts: ["localhost", "127.0.0.1", "db-test"],
  hint: "Unset DATABASE_URL to use the default, or set it to postgres://app:app@localhost:5433/app.",
};

/** The database name contains "test". */
const nameContainsTest = { databaseName: /test/ };

describe("assertTestDatabase, with a policy of port 5433 on a local host", () => {
  it.each([
    "postgres://app@localhost:5433/app",
    "postgres://app@127.0.0.1:5433/app",
    "postgres://app@db-test:5433/app",
  ])("accepts %s", (url) => {
    expect(() => assertTestDatabase(url, localPort5433)).not.toThrow();
  });

  it("refuses the development database on 5432, and says how to fix it", () => {
    const call = () => assertTestDatabase("postgres://app@localhost:5432/app", localPort5433);
    expect(call).toThrow(/Refusing to run the e2e suite against localhost:5432\/app/);
    expect(call).toThrow(/port 5432 is not 5433/);
    expect(call).toThrow(/Unset DATABASE_URL/);
  });

  it("treats a URL with no port as 5432", () => {
    expect(testDatabaseProblem("postgres://app@localhost/app", localPort5433)).toBe(
      "port 5432 is not 5433",
    );
  });

  it("refuses port 5433 on another host", () => {
    expect(testDatabaseProblem("postgres://app@192.0.2.13:5433/app", localPort5433)).toBe(
      "host 192.0.2.13 is not one of localhost, 127.0.0.1, db-test",
    );
  });

  it("never repeats the password", () => {
    // Built rather than written out, so the secret scanner has no connection string to chase.
    const url = new URL("postgres://app@192.0.2.13:5432/app");
    url.password = "hunter2";
    expect(() => assertTestDatabase(url.toString(), localPort5433)).toThrow(/192\.0\.2\.13:5432/);
    expect(() => assertTestDatabase(url.toString(), localPort5433)).not.toThrow(/hunter2/);
    expect(() => assertTestDatabase("not a url hunter2", localPort5433)).not.toThrow(/hunter2/);
  });
});

describe("assertTestDatabase, with a policy of a database name that contains test", () => {
  it("accepts a database whose name contains test, on any host", () => {
    expect(() =>
      assertTestDatabase("postgres://app@postgres:5432/app_test", nameContainsTest),
    ).not.toThrow();
  });

  it("refuses one whose name does not", () => {
    expect(() => assertTestDatabase("postgres://app@localhost:5442/app", nameContainsTest)).toThrow(
      /the database name "app" does not match \/test\//,
    );
  });
});

it("refuses a policy with no conditions, which would accept everything", () => {
  expect(() => assertTestDatabase("postgres://localhost:5432/prod", {})).toThrow(/at least one of/);
});

it("refuses an unparseable URL", () => {
  expect(testDatabaseProblem("", localPort5433)).toBe("the URL could not be parsed");
});

describe("testDatabaseUrl", () => {
  const fallback = "postgres://app@localhost:5433/app";

  it("prefers the variable, so CI can point at its service container", () => {
    expect(
      testDatabaseUrl(fallback, { env: { DATABASE_URL: "postgres://x@db-test:5433/x" } }),
    ).toBe("postgres://x@db-test:5433/x");
  });

  it("falls back to the test database", () => {
    expect(testDatabaseUrl(fallback, { env: {} })).toBe(fallback);
  });

  it("reads another variable when asked", () => {
    expect(
      testDatabaseUrl(fallback, { variable: "E2E_DATABASE_URL", env: { E2E_DATABASE_URL: "x" } }),
    ).toBe("x");
  });
});

describe("emptyDatabase", () => {
  function fakeDatabase(tables: string[]) {
    const statements: string[] = [];
    const query = async (statement: string) => {
      statements.push(statement);
      return statement.startsWith("select") ? tables.map((tablename) => ({ tablename })) : [];
    };
    return { statements, query };
  }

  it("truncates every table but PostGIS's, in one statement", async () => {
    const { statements, query } = fakeDatabase(["user", "place", "spatial_ref_sys"]);
    await expect(emptyDatabase(query)).resolves.toEqual(["user", "place"]);
    expect(statements).toEqual([
      "select tablename from pg_tables where schemaname = 'public'",
      'truncate "public"."user", "public"."place" restart identity cascade',
    ]);
  });

  it("does nothing to an empty schema", async () => {
    const { statements, query } = fakeDatabase(["spatial_ref_sys"]);
    await expect(emptyDatabase(query)).resolves.toEqual([]);
    expect(statements).toHaveLength(1);
  });

  it("quotes awkward names", async () => {
    const { statements, query } = fakeDatabase(['we"ird']);
    await emptyDatabase(query, { schema: "it's", keep: [] });
    expect(statements).toEqual([
      "select tablename from pg_tables where schemaname = 'it''s'",
      'truncate "it\'s"."we""ird" restart identity cascade',
    ]);
  });
});
