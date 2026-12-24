import { betterAuth } from "better-auth";
import { memoryAdapter } from "better-auth/adapters/memory";
import { admin } from "better-auth/plugins/admin";
import { describe, expect, it } from "vitest";

import {
  AccountError,
  type AuthLike,
  createPasswordUser,
  hasRole,
  normalizeEmail,
  resetPassword,
} from "../src/index.js";

const PASSWORD = "correct horse battery";
const NEW_PASSWORD = "staple paperclip lamp";

/**
 * A better-auth configured as the apps configure theirs: email and password with sign-up
 * closed, a 10-character floor, and the admin plugin for `role`. Each test gets its own
 * in-memory database.
 */
function makeAuth(options: { refuseUsers?: boolean } = {}) {
  const db: Record<string, Record<string, unknown>[]> = {
    user: [],
    session: [],
    account: [],
    verification: [],
  };
  const auth = betterAuth({
    database: memoryAdapter(db),
    secret: "a-test-secret-that-is-long-enough-for-better-auth",
    baseURL: "http://localhost:3000",
    emailAndPassword: { enabled: true, disableSignUp: true, minPasswordLength: 10 },
    plugins: [admin()],
    ...(options.refuseUsers
      ? { databaseHooks: { user: { create: { before: async () => false as const } } } }
      : {}),
    logger: { disabled: true },
  });
  return { auth, db };
}

type Auth = ReturnType<typeof makeAuth>["auth"];

/** The type check this package exists for: a real instance is an `AuthLike`. */
const asAuthLike = (auth: Auth): AuthLike => auth;

async function signIn(auth: Auth, email: string, password: string) {
  return auth.api.signInEmail({ body: { email, password } });
}

async function rejection(promise: Promise<unknown>): Promise<AccountError> {
  const error = await promise.then(
    () => {
      throw new Error("expected a rejection");
    },
    (e: unknown) => e,
  );
  expect(error).toBeInstanceOf(AccountError);
  return error as AccountError;
}

describe("normalizeEmail", () => {
  it("trims and lower-cases, as better-auth stores it", () => {
    expect(normalizeEmail("  You@Example.COM ")).toBe("you@example.com");
  });
});

describe("createPasswordUser", () => {
  it("creates an account that can sign in, though sign-up is closed", async () => {
    const { auth } = makeAuth();
    await expect(
      auth.api.signUpEmail({ body: { email: "a@example.com", name: "A", password: PASSWORD } }),
    ).rejects.toThrow();

    const { id } = await createPasswordUser(asAuthLike(auth), {
      email: " A@Example.com ",
      name: "A",
      password: PASSWORD,
    });

    const result = await signIn(auth, "a@example.com", PASSWORD);
    expect(result.user.id).toBe(id);
    expect(result.user.email).toBe("a@example.com");
    expect(result.user.emailVerified).toBe(true);
  });

  it("sets further fields, such as the admin plugin's role", async () => {
    const { auth, db } = makeAuth();
    await createPasswordUser(auth, {
      email: "admin@example.com",
      name: "Admin",
      password: PASSWORD,
      fields: { role: "admin" },
    });
    expect(db.user?.[0]?.role).toBe("admin");
  });

  it("refuses an email that is taken, in any case", async () => {
    const { auth } = makeAuth();
    await createPasswordUser(auth, { email: "a@example.com", name: "A", password: PASSWORD });
    const error = await rejection(
      createPasswordUser(auth, { email: "A@EXAMPLE.COM", name: "B", password: PASSWORD }),
    );
    expect(error.reason).toBe("exists");
  });

  it("refuses a password outside the config's limits, and creates nothing", async () => {
    const { auth, db } = makeAuth();
    const short = await rejection(
      createPasswordUser(auth, { email: "a@example.com", name: "A", password: "123456789" }),
    );
    expect(short.reason).toBe("too-short");
    expect(short.message).toBe("Password must be at least 10 characters.");
    const long = await rejection(
      createPasswordUser(auth, { email: "a@example.com", name: "A", password: "x".repeat(129) }),
    );
    expect(long.reason).toBe("too-long");
    expect(db.user).toHaveLength(0);
    expect(db.account).toHaveLength(0);
  });

  it("reports a database hook that refused the user", async () => {
    const { auth, db } = makeAuth({ refuseUsers: true });
    const error = await rejection(
      createPasswordUser(auth, { email: "a@example.com", name: "A", password: PASSWORD }),
    );
    expect(error.reason).toBe("not-created");
    expect(db.account).toHaveLength(0);
  });

  it("never puts the password in an error", async () => {
    const { auth } = makeAuth();
    const error = await rejection(
      createPasswordUser(auth, { email: "a@example.com", name: "A", password: "secret123" }),
    );
    expect(error.message).not.toContain("secret123");
  });
});

describe("resetPassword", () => {
  it("replaces the password and signs the account out everywhere", async () => {
    const { auth, db } = makeAuth();
    await createPasswordUser(auth, { email: "a@example.com", name: "A", password: PASSWORD });
    await signIn(auth, "a@example.com", PASSWORD);
    await signIn(auth, "a@example.com", PASSWORD);
    expect(db.session).toHaveLength(2);

    await resetPassword(auth, " A@example.com", NEW_PASSWORD);

    expect(db.session).toHaveLength(0);
    await expect(signIn(auth, "a@example.com", PASSWORD)).rejects.toThrow();
    await expect(signIn(auth, "a@example.com", NEW_PASSWORD)).resolves.toBeTruthy();
    expect(db.account).toHaveLength(1);
  });

  it("gives a password login to an account that had only a social one", async () => {
    const { auth, db } = makeAuth();
    const ctx = await auth.$context;
    const social = await ctx.internalAdapter.createUser(
      { email: "s@example.com", name: "S", emailVerified: true },
      { method: "oauth" },
    );
    await ctx.internalAdapter.linkAccount({
      userId: social.id,
      providerId: "google",
      accountId: "google-sub-1",
    });

    const { userId } = await resetPassword(auth, "s@example.com", NEW_PASSWORD);

    expect(userId).toBe(social.id);
    expect(db.account?.map((a) => a.providerId).sort()).toEqual(["credential", "google"]);
    await expect(signIn(auth, "s@example.com", NEW_PASSWORD)).resolves.toBeTruthy();
  });

  it("refuses an unknown email", async () => {
    const { auth } = makeAuth();
    const error = await rejection(resetPassword(auth, "nobody@example.com", NEW_PASSWORD));
    expect(error.reason).toBe("unknown-email");
  });

  it("refuses a short password before writing anything", async () => {
    const { auth } = makeAuth();
    await createPasswordUser(auth, { email: "a@example.com", name: "A", password: PASSWORD });
    const error = await rejection(resetPassword(auth, "a@example.com", "short"));
    expect(error.reason).toBe("too-short");
    await expect(signIn(auth, "a@example.com", PASSWORD)).resolves.toBeTruthy();
  });

  it("resets only the accounts `allow` lets through", async () => {
    const { auth } = makeAuth();
    await createPasswordUser(auth, {
      email: "admin@example.com",
      name: "Admin",
      password: PASSWORD,
      fields: { role: "user,admin" },
    });
    await createPasswordUser(auth, { email: "u@example.com", name: "U", password: PASSWORD });
    const allow = hasRole("admin");

    await expect(
      resetPassword(auth, "admin@example.com", NEW_PASSWORD, { allow }),
    ).resolves.toBeTruthy();
    const error = await rejection(resetPassword(auth, "u@example.com", NEW_PASSWORD, { allow }));
    expect(error.reason).toBe("not-allowed");
    await expect(signIn(auth, "u@example.com", PASSWORD)).resolves.toBeTruthy();
  });
});
