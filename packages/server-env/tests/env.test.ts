import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { describe, expect, expectTypeOf, it, vi } from "vitest";
import { z } from "zod";

import {
  auth,
  checkAtStartup,
  database,
  defineEnv,
  EnvError,
  e2eFlag,
  migrations,
  type Source,
  together,
} from "../src/index.js";

const LOCAL = "postgres://app:app@localhost:5442/app";

const caCert = join(mkdtempSync(join(tmpdir(), "server-env-")), "ca.pem");
writeFileSync(caCert, "not a real certificate; only its readability is checked\n");

const PRODUCTION = {
  NODE_ENV: "production",
  DATABASE_URL: `postgres://app@192.0.2.10:5432/app?sslmode=verify-full&sslrootcert=${caCert}`,
  BETTER_AUTH_SECRET: "x".repeat(32),
  BETTER_AUTH_URL: "https://app.example.test",
  BETTER_AUTH_TRUSTED_ORIGINS: "https://app.example.test, https://other.example.test",
} as const;

/** An app's environment, built from the fragments: database, auth and its own e2e switch. */
const server = defineEnv(({ production }) => [
  database({ production, localUrl: LOCAL }),
  auth({ production }),
  {
    shape: {
      LEDGER_E2E: z
        .literal("1")
        .optional()
        .transform((v) => v === "1"),
    },
  },
]);

const databaseOnly = defineEnv(({ production }) => [database({ production, localUrl: LOCAL })]);

function errorOf(fn: () => unknown): EnvError {
  try {
    fn();
  } catch (error) {
    expect(error).toBeInstanceOf(EnvError);
    return error as EnvError;
  }
  throw new Error("expected an EnvError");
}

describe("defineEnv", () => {
  it("accepts a complete production environment", () => {
    const env = server.parse({ ...PRODUCTION });
    expect(env.DATABASE_URL).toBe(PRODUCTION.DATABASE_URL);
    expect(env.BETTER_AUTH_TRUSTED_ORIGINS).toEqual([
      "https://app.example.test",
      "https://other.example.test",
    ]);
    expect(env.LEDGER_E2E).toBe(false);
  });

  it("types the parsed environment from every fragment", () => {
    const env = server.parse({});
    expectTypeOf(env.DATABASE_URL).toEqualTypeOf<string>();
    expectTypeOf(env).not.toHaveProperty("DATABASE_CA_CERT");
    expectTypeOf(env.BETTER_AUTH_SECRET).toEqualTypeOf<string | undefined>();
    expectTypeOf(env.BETTER_AUTH_TRUSTED_ORIGINS).toEqualTypeOf<string[]>();
    expectTypeOf(env.LEDGER_E2E).toEqualTypeOf<boolean>();
  });

  it("keeps the types when a together() fragment is mixed in", () => {
    const env = defineEnv(({ production }) => [
      database({ production, localUrl: LOCAL }),
      together("GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET"),
      { shape: { GOOGLE_CLIENT_ID: z.string().optional() } },
    ]).parse({});
    expectTypeOf(env.DATABASE_URL).toEqualTypeOf<string>();
    expectTypeOf(env.GOOGLE_CLIENT_ID).toEqualTypeOf<string | undefined>();
  });

  it("fills local defaults outside production", () => {
    const env = server.parse({});
    expect(env.DATABASE_URL).toBe(LOCAL);
    expect(env.BETTER_AUTH_SECRET).toBeUndefined();
    expect(env.BETTER_AUTH_TRUSTED_ORIGINS).toEqual([]);
  });

  it("names every missing variable in production, rather than defaulting", () => {
    const error = errorOf(() => server.parse({ NODE_ENV: "production" }));
    expect(error.message).toContain("Invalid environment (production)");
    expect(error.problems).toEqual([
      { name: "DATABASE_URL", message: "is not set" },
      { name: "BETTER_AUTH_SECRET", message: "is not set" },
      { name: "BETTER_AUTH_URL", message: "is not set" },
    ]);
    expect(error.message).toContain("  DATABASE_URL: is not set");
  });

  it("treats an empty or blank value as unset", () => {
    for (const blank of ["", "   "]) {
      const error = errorOf(() => server.parse({ ...PRODUCTION, BETTER_AUTH_SECRET: blank }));
      expect(error.problems).toEqual([{ name: "BETTER_AUTH_SECRET", message: "is not set" }]);
    }
  });

  it("reports field and cross-variable problems together", () => {
    const error = errorOf(() =>
      server.parse({
        ...PRODUCTION,
        DATABASE_URL: "postgres://app@192.0.2.10:5432/app?sslmode=verify-full",
        BETTER_AUTH_SECRET: "short",
      }),
    );
    expect(error.problems.map((p) => p.name)).toEqual(["BETTER_AUTH_SECRET", "DATABASE_URL"]);
  });

  it("never puts a value in the message", () => {
    const secret = "a-secret-value-that-is-too-short";
    const error = errorOf(() =>
      server.parse({
        ...PRODUCTION,
        BETTER_AUTH_SECRET: secret.slice(0, 20),
        BETTER_AUTH_URL: "not a url with a secret in it",
        DATABASE_URL: "mysql://user:hunter2@localhost/db",
      }),
    );
    expect(error.message).not.toContain(secret.slice(0, 20));
    expect(error.message).not.toContain("hunter2");
    expect(error.message).not.toContain("not a url");
  });

  it("parses process.env once in get()", () => {
    const before = process.env.LEDGER_E2E;
    process.env.LEDGER_E2E = "1";
    try {
      const env = defineEnv(() => [{ shape: { LEDGER_E2E: z.string().optional() } }]);
      expect(env.get().LEDGER_E2E).toBe("1");
      process.env.LEDGER_E2E = "changed";
      expect(env.get().LEDGER_E2E).toBe("1");
    } finally {
      if (before === undefined) delete process.env.LEDGER_E2E;
      else process.env.LEDGER_E2E = before;
    }
  });
});

describe("database", () => {
  it("rejects a URL that is not postgres", () => {
    const error = errorOf(() => databaseOnly.parse({ DATABASE_URL: "mysql://x@localhost/db" }));
    expect(error.problems).toEqual([
      { name: "DATABASE_URL", message: "must be a postgres:// URL" },
    ]);
  });

  it("accepts postgresql:// as well", () => {
    const url = "postgresql://x@localhost/db";
    expect(databaseOnly.parse({ DATABASE_URL: url }).DATABASE_URL).toBe(url);
  });

  it.each(["verify-full", "verify-ca"])("requires a CA certificate for sslmode=%s", (mode) => {
    const error = errorOf(() =>
      databaseOnly.parse({ DATABASE_URL: `postgres://x@192.0.2.1/db?sslmode=${mode}` }),
    );
    expect(error.problems).toEqual([
      {
        name: "DATABASE_URL",
        message: `sslmode=${mode} needs sslrootcert=<path to the CA certificate>, or "system"`,
      },
    ]);
  });

  it("accepts the CA certificate as sslrootcert in the URL", () => {
    const url = `postgres://x@192.0.2.1/db?sslmode=verify-full&sslrootcert=${caCert}`;
    expect(databaseOnly.parse({ DATABASE_URL: url }).DATABASE_URL).toBe(url);
  });

  it("accepts sslrootcert=system without a file", () => {
    const url = "postgres://x@db.example.test/db?sslmode=verify-full&sslrootcert=system";
    expect(databaseOnly.parse({ DATABASE_URL: url }).DATABASE_URL).toBe(url);
  });

  it("no longer takes DATABASE_CA_CERT in place of sslrootcert", () => {
    const url = "postgres://x@192.0.2.1/db?sslmode=verify-full";
    const error = errorOf(() =>
      databaseOnly.parse({ DATABASE_URL: url, DATABASE_CA_CERT: caCert }),
    );
    expect(error.problems.map((p) => p.name)).toEqual(["DATABASE_URL"]);
  });

  it("fails on an sslrootcert that cannot be read, without printing the URL", () => {
    // Interpolated rather than written into the URL, so the secret scan sees no credential.
    const marker = "must-not-appear";
    const url = `postgres://x:${marker}@192.0.2.1/db?sslmode=require&sslrootcert=/nonexistent/ca.pem`;
    const error = errorOf(() => databaseOnly.parse({ DATABASE_URL: url }));
    expect(error.problems).toEqual([
      { name: "DATABASE_URL", message: "cannot read sslrootcert /nonexistent/ca.pem" },
    ]);
    expect(error.message).not.toContain(marker);
  });

  it("leaves sslmode=require and no sslmode alone", () => {
    expect(() =>
      databaseOnly.parse({ DATABASE_URL: "postgres://x@h/db?sslmode=require" }),
    ).not.toThrow();
    expect(() => databaseOnly.parse({})).not.toThrow();
  });

  it("takes a readability check for tests", () => {
    const env = defineEnv(({ production }) => [
      database({ production, localUrl: LOCAL, fileIsReadable: () => true }),
    ]);
    const url = "postgres://x@192.0.2.1/db?sslmode=verify-full&sslrootcert=/anywhere";
    expect(env.parse({ DATABASE_URL: url }).DATABASE_URL).toBe(url);
  });

  it("does not need the auth variables", () => {
    const { BETTER_AUTH_SECRET: _s, BETTER_AUTH_URL: _u, ...rest } = PRODUCTION;
    expect(databaseOnly.parse(rest).DATABASE_URL).toBe(PRODUCTION.DATABASE_URL);
  });
});

describe("auth", () => {
  it("rejects a short secret, a bad URL and a bad trusted origin by name", () => {
    const error = errorOf(() =>
      server.parse({
        ...PRODUCTION,
        BETTER_AUTH_SECRET: "short",
        BETTER_AUTH_URL: "app.example.test",
        BETTER_AUTH_TRUSTED_ORIGINS: "https://ok.example.test,not-a-url",
      }),
    );
    expect(error.problems).toEqual([
      { name: "BETTER_AUTH_SECRET", message: "must be at least 32 characters" },
      { name: "BETTER_AUTH_URL", message: "must be an http(s) URL" },
      { name: "BETTER_AUTH_TRUSTED_ORIGINS", message: "must be an http(s) URL" },
    ]);
  });

  it("still checks a value that is set outside production", () => {
    const error = errorOf(() => server.parse({ BETTER_AUTH_SECRET: "short" }));
    expect(error.message).toContain("Invalid environment (development)");
    expect(error.problems).toEqual([
      { name: "BETTER_AUTH_SECRET", message: "must be at least 32 characters" },
    ]);
  });
});

describe("together", () => {
  const google = defineEnv(() => [together("GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET")]);
  const microsoft = defineEnv(() => [
    together("MICROSOFT_TENANT_ID", "MICROSOFT_CLIENT_ID", "MICROSOFT_CLIENT_SECRET"),
  ]);

  it("passes with all or none set", () => {
    expect(() => google.parse({})).not.toThrow();
    expect(() => google.parse({ GOOGLE_CLIENT_ID: "id", GOOGLE_CLIENT_SECRET: "s" })).not.toThrow();
  });

  it("names the missing half of a pair, in either direction", () => {
    expect(errorOf(() => google.parse({ GOOGLE_CLIENT_ID: "id" })).problems).toEqual([
      {
        name: "GOOGLE_CLIENT_SECRET",
        message:
          "is not set, but GOOGLE_CLIENT_ID is: set all of GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET, or none",
      },
    ]);
    expect(errorOf(() => google.parse({ GOOGLE_CLIENT_SECRET: "s" })).problems[0]?.name).toBe(
      "GOOGLE_CLIENT_ID",
    );
  });

  it("names each missing member of a larger group", () => {
    const error = errorOf(() => microsoft.parse({ MICROSOFT_CLIENT_ID: "id" }));
    expect(error.problems.map((p) => p.name)).toEqual([
      "MICROSOFT_TENANT_ID",
      "MICROSOFT_CLIENT_SECRET",
    ]);
    expect(error.problems[0]?.message).toBe(
      "is not set, but MICROSOFT_CLIENT_ID is: set all of MICROSOFT_TENANT_ID, MICROSOFT_CLIENT_ID and MICROSOFT_CLIENT_SECRET, or none",
    );
  });

  it("counts a blank value as unset", () => {
    expect(() => google.parse({ GOOGLE_CLIENT_ID: "id", GOOGLE_CLIENT_SECRET: " " })).toThrow(
      EnvError,
    );
  });
});

describe("checkAtStartup", () => {
  const production: Source = { NODE_ENV: "production" };
  const exit = vi.fn((code: number) => {
    throw new Error(`exit ${code}`);
  }) as unknown as (code: number) => never;

  it("does nothing when the check passes", async () => {
    await expect(checkAtStartup(() => undefined, { source: production, exit })).resolves.toBe(
      undefined,
    );
  });

  it("prints the message and exits 1 in production, for any error", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      await expect(
        checkAtStartup(() => server.parse({ NODE_ENV: "production" }), {
          source: production,
          exit,
        }),
      ).rejects.toThrow("exit 1");
      expect(log).toHaveBeenLastCalledWith(expect.stringContaining("DATABASE_URL: is not set"));

      const boom = new Error("not an env problem");
      await expect(
        checkAtStartup(
          async () => {
            throw boom;
          },
          { source: production, exit },
        ),
      ).rejects.toThrow("exit 1");
      expect(log).toHaveBeenLastCalledWith(boom);
    } finally {
      log.mockRestore();
    }
  });

  it("rethrows outside production", async () => {
    await expect(
      checkAtStartup(() => server.parse({ BETTER_AUTH_SECRET: "short" }), { source: {}, exit }),
    ).rejects.toBeInstanceOf(EnvError);
  });
});

describe("migrations", () => {
  const env = defineEnv(() => [migrations()]);

  it("defaults MIGRATIONS_DIR to drizzle, and takes a set value", () => {
    expect(env.parse({}).MIGRATIONS_DIR).toBe("drizzle");
    expect(env.parse({ MIGRATIONS_DIR: "/app/drizzle" }).MIGRATIONS_DIR).toBe("/app/drizzle");
    expectTypeOf(env.parse({}).MIGRATIONS_DIR).toEqualTypeOf<string>();
  });
});

describe("e2eFlag", () => {
  const env = defineEnv(({ production }) => [
    database({ production, localUrl: LOCAL }),
    e2eFlag("APP_E2E"),
  ]);

  it('is true for "1" and false when unset, in production too', () => {
    expect(env.parse({ APP_E2E: "1" }).APP_E2E).toBe(true);
    expect(env.parse({}).APP_E2E).toBe(false);
    expect(env.parse({ ...PRODUCTION, APP_E2E: "1" }).APP_E2E).toBe(true);
    expectTypeOf(env.parse({}).APP_E2E).toEqualTypeOf<boolean>();
  });

  it("refuses anything else by name, so a typo can't half-enable it", () => {
    for (const value of ["true", "yes", "0"]) {
      expect(() => env.parse({ APP_E2E: value })).toThrow(/APP_E2E: must be "1" or unset/);
    }
  });

  it("treats an empty value as unset", () => {
    expect(env.parse({ APP_E2E: "" }).APP_E2E).toBe(false);
  });
});
