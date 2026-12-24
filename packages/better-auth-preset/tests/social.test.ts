import { randomUUID } from "node:crypto";

import { betterAuth } from "better-auth";
import { memoryAdapter } from "better-auth/adapters/memory";
import type { GoogleProfile } from "better-auth/social-providers";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { GOOGLE_OFFLINE_ACCESS, socialSignInError } from "../src/client.js";
import { closedAuth, closedSocial } from "../src/index.js";

const BASE = "http://localhost:3000";
const PASSWORD = "correct horse battery";
const CALENDAR = "https://www.googleapis.com/auth/calendar.readonly";

/** Who Google says is signing in, and what its token endpoint hands back next. */
interface GoogleSide {
  profile: { sub: string; email: string; email_verified: boolean };
  refreshToken?: string | undefined;
  /** The scopes granted so far, which Google's token response lists. */
  scope?: string;
}

/**
 * A better-auth with the preset and one Google provider, configured for signing in as an app
 * does (no scopes beyond the default, no consent screen). Google itself is two stubs: the token
 * endpoint, reached through `fetch`, and `getUserInfo`, which reads {@link GoogleSide}.
 */
function makeAuth(google: GoogleSide) {
  const db: {
    [table in "user" | "session" | "account" | "verification"]: Record<string, unknown>[];
  } = {
    user: [],
    session: [],
    account: [],
    verification: [],
  };
  const preset = closedAuth({ cookiePrefix: "testapp", minPasswordLength: 10 });
  const withId = <T extends object>(data: T) => ({ data: { ...data, id: randomUUID() } });
  const auth = betterAuth({
    ...preset,
    database: memoryAdapter(db),
    secret: "a-test-secret-that-is-long-enough-for-better-auth",
    baseURL: BASE,
    socialProviders: closedSocial({
      google: {
        clientId: "client",
        clientSecret: "secret",
        getUserInfo: async () => ({
          user: {
            name: "Jo",
            email: google.profile.email,
            emailVerified: google.profile.email_verified,
          },
          // Only what better-auth reads: the account id comes from `sub`.
          data: google.profile as GoogleProfile,
        }),
      },
    }),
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
    logger: { disabled: true },
  });
  return { auth, db };
}

type Auth = ReturnType<typeof makeAuth>["auth"];

/** Cookies as a browser keeps them: name to value, the latest wins. */
class Jar {
  private cookies = new Map<string, string>();
  take(response: Response) {
    for (const line of response.headers.getSetCookie()) {
      const [pair = ""] = line.split(";");
      const at = pair.indexOf("=");
      this.cookies.set(pair.slice(0, at), pair.slice(at + 1));
    }
  }
  get header() {
    return [...this.cookies].map(([k, v]) => `${k}=${v}`).join("; ");
  }
  has(name: string) {
    return Boolean(this.cookies.get(name));
  }
}

async function post(auth: Auth, jar: Jar, path: string, body: unknown) {
  const response = await auth.handler(
    new Request(`${BASE}/api/auth${path}`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: BASE, cookie: jar.header },
      body: JSON.stringify(body),
    }),
  );
  jar.take(response);
  return response;
}

/**
 * Starts a sign-in or a link, follows Google straight back with a code, and returns the
 * authorisation URL that was built and where the callback sent the browser.
 */
async function roundTrip(auth: Auth, jar: Jar, path: string, body: Record<string, unknown>) {
  const started = await post(auth, jar, path, {
    provider: "google",
    callbackURL: "/",
    errorCallbackURL: "/login",
    ...body,
  });
  expect(started.status).toBe(200);
  const authorize = new URL(((await started.json()) as { url: string }).url);
  const callback = await auth.handler(
    new Request(
      `${BASE}/api/auth/callback/google?code=c&state=${authorize.searchParams.get("state")}`,
      { headers: { cookie: jar.header } },
    ),
  );
  jar.take(callback);
  return { authorize, location: new URL(callback.headers.get("location") ?? "", BASE) };
}

async function passwordUser(auth: Auth, email: string) {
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

const SESSION = "testapp.session_token";

describe("social sign-in with the preset", () => {
  let google: GoogleSide;

  beforeEach(() => {
    google = { profile: { sub: "g-1", email: "jo@example.com", email_verified: true } };
    vi.stubGlobal("fetch", async (input: Request | string | URL) => {
      const url = String(input instanceof Request ? input.url : input);
      if (!url.startsWith("https://oauth2.googleapis.com/token")) {
        throw new Error(`unexpected fetch ${url}`);
      }
      const body = {
        access_token: `at-${randomUUID()}`,
        expires_in: 3599,
        token_type: "Bearer",
        ...(google.refreshToken ? { refresh_token: google.refreshToken } : {}),
        ...(google.scope ? { scope: google.scope } : {}),
      };
      return new Response(JSON.stringify(body), {
        headers: { "content-type": "application/json" },
      });
    });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("refuses a Google account whose verified email matches a login it was never connected to", async () => {
    const { auth, db } = makeAuth(google);
    await passwordUser(auth, "jo@example.com");
    const jar = new Jar();
    const { location } = await roundTrip(auth, jar, "/sign-in/social", {});
    expect(location.pathname).toBe("/login");
    expect(location.searchParams.get("error")).toBe("account_not_linked");
    expect(jar.has(SESSION)).toBe(false);
    expect(db.account.filter((a) => a.providerId === "google")).toHaveLength(0);
  });

  it("refuses a Google account that matches no login, without making one", async () => {
    const { auth, db } = makeAuth(google);
    const jar = new Jar();
    const { location } = await roundTrip(auth, jar, "/sign-in/social", {});
    expect(location.searchParams.get("error")).toBe("signup_disabled");
    expect(db.user).toHaveLength(0);
  });

  it("signs in to the login that connected the Google account, whatever its email", async () => {
    const { auth, db } = makeAuth(google);
    const user = await passwordUser(auth, "jo@home.example");

    const signedIn = new Jar();
    expect(
      (
        await post(auth, signedIn, "/sign-in/email", {
          email: "jo@home.example",
          password: PASSWORD,
        })
      ).status,
    ).toBe(200);
    google.refreshToken = "refresh-1";
    google.scope = `openid email profile ${CALENDAR}`;
    const link = await roundTrip(auth, signedIn, "/link-social", {
      scopes: [CALENDAR],
      additionalParams: GOOGLE_OFFLINE_ACCESS,
    });
    expect(link.location.pathname).toBe("/");
    expect(link.authorize.searchParams.get("prompt")).toBe("consent");
    expect(link.authorize.searchParams.get("access_type")).toBe("offline");
    expect(link.authorize.searchParams.get("scope")).toContain(CALENDAR);

    // Later, on another device: Google gives no refresh token without offline access.
    // include_granted_scopes (better-auth's default for Google) keeps the calendar scope on it.
    google.refreshToken = undefined;
    const fresh = new Jar();
    const signIn = await roundTrip(auth, fresh, "/sign-in/social", {});
    expect(signIn.location.pathname).toBe("/");
    expect(fresh.has(SESSION)).toBe(true);
    expect(signIn.authorize.searchParams.get("prompt")).toBeNull();
    expect(signIn.authorize.searchParams.get("access_type")).toBeNull();
    expect(signIn.authorize.searchParams.get("scope")).not.toContain(CALENDAR);

    const session = db.session.at(-1);
    expect(session?.userId).toBe(user.id);
    // Signing in keeps what connecting stored: the refresh token and the scopes granted.
    const account = db.account.find((a) => a.providerId === "google");
    expect(account?.refreshToken).toBe("refresh-1");
    expect(account?.scope).toContain(CALENDAR);
  });
});

describe("closedAuth's linking", () => {
  it("links only on purpose, and trusts only the providers named", () => {
    expect(closedAuth({ cookiePrefix: "a", minPasswordLength: 10 }).account).toEqual({
      accountLinking: {
        enabled: true,
        disableImplicitLinking: true,
        allowDifferentEmails: true,
        trustedProviders: [],
      },
    });
    const trusting = closedAuth({
      cookiePrefix: "a",
      minPasswordLength: 10,
      trustedProviders: ["microsoft"],
    });
    expect(trusting.account.accountLinking.trustedProviders).toEqual(["microsoft"]);
  });
});

describe("socialSignInError", () => {
  it("says nothing without an error", () => {
    expect(socialSignInError(null)).toBeNull();
    expect(socialSignInError("")).toBeNull();
  });

  it("gives the same message whether or not the email has a login", () => {
    expect(socialSignInError("account_not_linked", "That Google account")).toBe(
      socialSignInError("signup_disabled", "That Google account"),
    );
    expect(socialSignInError("signup_disabled", "That Google account")).toMatch(
      /^That Google account is not connected/,
    );
  });

  it("has a message for a cancelled sign-in and for anything else", () => {
    expect(socialSignInError("access_denied")).toBe("Sign-in was cancelled.");
    expect(socialSignInError("state_mismatch")).toMatch(/did not work/);
  });
});
