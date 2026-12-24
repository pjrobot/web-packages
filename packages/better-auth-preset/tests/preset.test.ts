import { randomUUID } from "node:crypto";

import { betterAuth } from "better-auth";
import { memoryAdapter } from "better-auth/adapters/memory";
import { admin } from "better-auth/plugins/admin";
import { describe, expect, it } from "vitest";

import { closedAuth, closedSocial, refuseUserCreation } from "../src/index.js";

const BASE = "http://localhost:3000";
const PASSWORD = "correct horse battery";

/**
 * A better-auth with the preset spread in, as an app's `server/auth.ts` does. With
 * `generateId: false` the ids come from the database; Postgres has uuid defaults, and the
 * memory adapter has none, so the test supplies one in a `before` hook that runs ahead of the
 * guard. `reopen` turns email sign-up back on, to show the guard holds without the flag.
 */
function makeAuth(options: { reopen?: boolean; e2e?: boolean; createUserPaths?: string[] } = {}) {
  const db: Record<string, Record<string, unknown>[]> = {
    user: [],
    session: [],
    account: [],
    verification: [],
  };
  const preset = closedAuth({
    cookiePrefix: "testapp",
    minPasswordLength: 10,
    ...(options.e2e ? { e2e: true } : {}),
    ...(options.createUserPaths ? { createUserPaths: options.createUserPaths } : {}),
  });
  const withId = <T extends object>(data: T) => ({ data: { ...data, id: randomUUID() } });
  const auth = betterAuth({
    ...preset,
    database: memoryAdapter(db),
    secret: "a-test-secret-that-is-long-enough-for-better-auth",
    baseURL: BASE,
    emailAndPassword: { ...preset.emailAndPassword, disableSignUp: !options.reopen },
    databaseHooks: {
      user: {
        create: {
          before: async (user, ctx) => {
            await preset.databaseHooks.user.create.before(user, ctx);
            return withId(user);
          },
        },
      },
      session: { create: { before: async (s) => withId(s) } },
      account: { create: { before: async (a) => withId(a) } },
    },
    plugins: [admin()],
    logger: { disabled: true },
  });
  return { auth, db };
}

type Auth = ReturnType<typeof makeAuth>["auth"];

function post(auth: Auth, path: string, body: unknown) {
  return auth.handler(
    new Request(`${BASE}/api/auth${path}`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: BASE },
      body: JSON.stringify(body),
    }),
  );
}

/** A password user made the way the app's scripts make one: outside any request. */
async function scriptUser(auth: Auth, email: string) {
  const ctx = await auth.$context;
  const user = await ctx.internalAdapter.createUser(
    { email, name: email, emailVerified: true },
    { method: "email-password" },
  );
  await ctx.internalAdapter.linkAccount({
    userId: user.id,
    providerId: "credential",
    accountId: user.id,
    password: await ctx.password.hash(PASSWORD),
  });
  return user;
}

describe("closedAuth", () => {
  it("sets the shared options", () => {
    const preset = closedAuth({ cookiePrefix: "myapp", minPasswordLength: 10 });
    expect(preset.advanced).toEqual({ database: { generateId: false }, cookiePrefix: "myapp" });
    expect(preset.emailAndPassword).toEqual({
      enabled: true,
      disableSignUp: true,
      minPasswordLength: 10,
    });
    expect("rateLimit" in preset).toBe(false);
  });

  it("turns the rate limiter off only for e2e", () => {
    const preset = closedAuth({ cookiePrefix: "myapp", minPasswordLength: 10, e2e: true });
    expect(preset.rateLimit).toEqual({ enabled: false });
  });

  it("refuses an empty cookie prefix", () => {
    expect(() => closedAuth({ cookiePrefix: " ", minPasswordLength: 10 })).toThrow(/cookiePrefix/);
  });

  it("closes the sign-up endpoint", async () => {
    const { auth, db } = makeAuth();
    const response = await post(auth, "/sign-up/email", {
      email: "a@example.com",
      name: "A",
      password: PASSWORD,
    });
    expect(response.ok).toBe(false);
    expect(db.user).toHaveLength(0);
  });

  it("refuses sign-up from the user table even with the flag reopened", async () => {
    const { auth, db } = makeAuth({ reopen: true });
    const response = await post(auth, "/sign-up/email", {
      email: "a@example.com",
      name: "A",
      password: PASSWORD,
    });
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ message: "Sign-up is closed." });
    expect(db.user).toHaveLength(0);
  });

  it("lets the app's scripts create users, outside any request", async () => {
    const { auth, db } = makeAuth();
    await scriptUser(auth, "a@example.com");
    expect(db.user).toHaveLength(1);
  });

  it("prefixes the session cookie", async () => {
    const { auth } = makeAuth();
    await scriptUser(auth, "a@example.com");
    const response = await post(auth, "/sign-in/email", {
      email: "a@example.com",
      password: PASSWORD,
    });
    expect(response.status).toBe(200);
    expect(response.headers.get("set-cookie")).toMatch(/^testapp\.session_token=/);
  });

  it("allows the endpoints listed in createUserPaths, and only those", async () => {
    const body = { email: "b@example.com", name: "B", password: PASSWORD, role: "admin" as const };

    const closed = makeAuth();
    await expect(closed.auth.api.createUser({ body })).rejects.toThrow("Sign-up is closed.");
    expect(closed.db.user).toHaveLength(0);

    const open = makeAuth({ createUserPaths: ["/admin/create-user"] });
    const { user } = await open.auth.api.createUser({ body });
    expect(user.role).toBe("admin");
  });
});

describe("refuseUserCreation", () => {
  it("passes with no endpoint and refuses any unlisted one", async () => {
    const guard = refuseUserCreation(["/admin/create-user"]);
    await expect(guard({}, null)).resolves.toBeUndefined();
    await expect(guard({}, { path: "/admin/create-user" })).resolves.toBeUndefined();
    await expect(guard({}, { path: "/callback/:id" })).rejects.toThrow("Sign-up is closed.");
    await expect(guard({}, {})).rejects.toThrow("Sign-up is closed.");
  });
});

describe("closedSocial", () => {
  it("sets disableSignUp on every provider and keeps the rest", () => {
    const providers = closedSocial({
      google: { clientId: "g", clientSecret: "gs", scope: ["calendar"] },
      apple: { clientId: "a", clientSecret: "as" },
    });
    expect(providers).toEqual({
      google: { clientId: "g", clientSecret: "gs", scope: ["calendar"], disableSignUp: true },
      apple: { clientId: "a", clientSecret: "as", disableSignUp: true },
    });
  });
});
