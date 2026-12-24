import { describe, expect, it } from "vitest";

import { type Connection, prepareTestDatabase } from "../src/index.js";

/**
 * A fake server that records every connection and statement. `databases` is what exists;
 * `tables` is what the test database holds.
 */
function server(databases: string[], tables: string[] = ["user", "session"]) {
  const log: string[] = [];
  const connect = (url: string): Connection => {
    const db = new URL(url).pathname.slice(1);
    log.push(`open ${db}`);
    return {
      query: async (statement) => {
        log.push(`${db}: ${statement}`);
        if (statement.startsWith("select 1 from pg_database")) {
          const wanted = /datname = '(.*)'$/.exec(statement)?.[1];
          return databases.includes(wanted ?? "") ? [{ "?column?": 1 }] : [];
        }
        if (statement.startsWith("select tablename"))
          return tables.map((tablename) => ({ tablename }));
        return [];
      },
      close: async () => {
        log.push(`close ${db}`);
      },
    };
  };
  const migrate = async (url: string) => {
    log.push(`migrate ${new URL(url).pathname.slice(1)}`);
  };
  return { log, connect, migrate };
}

const URL_ = "postgres://app:secret@localhost:5450/app_test";
const policy = { databaseName: /_test$/ };

describe("prepareTestDatabase", () => {
  it("creates a missing database, then migrates and empties it, closing every connection", async () => {
    const s = server(["postgres", "app"]);
    const emptied = await prepareTestDatabase({ url: URL_, policy, ...s });
    expect(emptied).toEqual(["user", "session"]);
    expect(s.log).toEqual([
      "open postgres",
      "postgres: select 1 from pg_database where datname = 'app_test'",
      'postgres: create database "app_test"',
      "close postgres",
      "migrate app_test",
      "open app_test",
      "app_test: select tablename from pg_tables where schemaname = 'public'",
      'app_test: truncate "public"."user", "public"."session" restart identity cascade',
      "close app_test",
    ]);
  });

  it("doesn't create a database that exists", async () => {
    const s = server(["postgres", "app_test"]);
    await prepareTestDatabase({ url: URL_, policy, ...s });
    expect(s.log.some((line) => line.includes("create database"))).toBe(false);
  });

  it("refuses any other database before connecting at all", async () => {
    const s = server(["postgres", "app"]);
    await expect(
      prepareTestDatabase({ url: "postgres://app:secret@localhost:5450/app", policy, ...s }),
    ).rejects.toThrow(/Refusing to run the e2e suite against localhost:5450\/app/);
    expect(s.log).toEqual([]);
  });

  it("closes the connection when a step fails, and doesn't go on", async () => {
    const s = server(["postgres", "app_test"]);
    const failing = (url: string): Connection => {
      const c = s.connect(url);
      return { ...c, query: async () => Promise.reject(new Error("connection reset")) };
    };
    await expect(
      prepareTestDatabase({ url: URL_, policy, connect: failing, migrate: s.migrate }),
    ).rejects.toThrow("connection reset");
    expect(s.log).toEqual(["open postgres", "close postgres"]);
  });

  it("uses another maintenance database, and passes the empty options on", async () => {
    const s = server(["template1", "app_test"], ["user", "spatial_ref_sys", "kept"]);
    const emptied = await prepareTestDatabase({
      url: URL_,
      policy,
      ...s,
      maintenanceDatabase: "template1",
      empty: { keep: ["kept", "spatial_ref_sys"] },
    });
    expect(s.log[0]).toBe("open template1");
    expect(emptied).toEqual(["user"]);
  });
});
