/**
 * Shared better-auth settings for web apps with sign-up closed: accounts made by the app's own
 * scripts, never by a visitor.
 *
 * Copied from app to app, these settings pick up gaps: one copy with no cookie prefix, another
 * whose social sign-in still created accounts. Each app keeps its own database, secret, URLs,
 * sessions, providers and plugins.
 */
import { APIError, type BetterAuthOptions } from "better-auth";

export interface ClosedAuthOptions {
  /**
   * Prefixes every cookie. Required: cookies are scoped by host, not port, so two apps on
   * localhost without their own prefixes sign each other out in development.
   */
  cookiePrefix: string;
  /** The password floor, also what `@peterramsay/auth-users` checks against. */
  minPasswordLength: number;
  /**
   * Turns better-auth's rate limiter off. It is on whenever NODE_ENV is production and allows
   * three email sign-ins per 10 seconds per IP; an e2e suite signs in once per test, from one
   * address, against a production build. Pass the app's e2e flag, set only by
   * `playwright.config.ts`, so a deployed server never has it.
   */
  e2e?: boolean;
  /**
   * Endpoints that may create a user, such as the admin plugin's `/admin/create-user`. None
   * by default.
   */
  createUserPaths?: readonly string[];
  /**
   * Providers better-auth may link without a verified email, such as Microsoft, whose work
   * accounts' ID tokens carry no `email_verified`. Safe because implicit linking is off: the
   * only link is the one a signed-in person makes on purpose. None by default.
   */
  trustedProviders?: readonly string[];
}

/**
 * The part of better-auth's endpoint context the guard reads. Exported so a consumer that emits
 * declarations can name the guard's type (TS4023 otherwise).
 */
export interface HookContext {
  path?: string;
}

/**
 * A `user.create.before` hook that refuses every user insert made while handling a request,
 * unless the endpoint is one of `paths`. Inserts made outside any request, by the app's own
 * scripts and e2e setup through better-auth's internal adapter, have no endpoint and pass.
 *
 * `disableSignUp` flags each close one way in: email sign-up, then each social provider. This
 * guards the table, so a provider or plugin added later, or a regression like the one before
 * better-auth 1.7.29 where id-token sign-in ignored the flag, cannot sign strangers up.
 */
export function refuseUserCreation(paths: readonly string[] = []) {
  return async (_user: unknown, ctx: HookContext | null | undefined): Promise<void> => {
    if (ctx && !paths.includes(ctx.path ?? "")) {
      throw new APIError("FORBIDDEN", { message: "Sign-up is closed." });
    }
  };
}

/**
 * Options to spread into `betterAuth({...})`:
 *
 * - `advanced.database.generateId: false`, so Postgres's uuid defaults make the ids, as for
 *   every other table.
 * - `advanced.cookiePrefix`.
 * - Email and password on, with sign-up closed.
 * - The rate limiter off when `e2e` is set.
 * - {@link refuseUserCreation} on the user table.
 * - Explicit linking only: a social account reaches a login only once a person signed in to
 *   that login has connected it (`linkSocial`). A provider account whose email merely matches
 *   a login gets nowhere, and the email of the one connected need not match.
 *
 * An app that sets its own `advanced`, `account` or `databaseHooks` must merge them with these
 * rather than spread over them.
 */
export function closedAuth(options: ClosedAuthOptions) {
  if (!options.cookiePrefix.trim()) {
    throw new Error("closedAuth: cookiePrefix must not be empty.");
  }
  return {
    advanced: {
      database: { generateId: false },
      cookiePrefix: options.cookiePrefix,
    },
    emailAndPassword: {
      enabled: true,
      disableSignUp: true,
      minPasswordLength: options.minPasswordLength,
    },
    account: {
      accountLinking: {
        enabled: true,
        disableImplicitLinking: true,
        allowDifferentEmails: true,
        trustedProviders: [...(options.trustedProviders ?? [])],
      },
    },
    databaseHooks: {
      user: { create: { before: refuseUserCreation(options.createUserPaths) } },
    },
    ...(options.e2e ? { rateLimit: { enabled: false } } : {}),
  } satisfies BetterAuthOptions;
}

/**
 * Sets `disableSignUp` on every social provider given, so signing in with one reaches only an
 * account that already exists. `emailAndPassword.disableSignUp` does not cover them.
 */
export function closedSocial<P extends Record<string, object>>(
  providers: P,
): { [K in keyof P]: P[K] & { disableSignUp: true } } {
  return Object.fromEntries(
    Object.entries(providers).map(([id, config]) => [id, { ...config, disableSignUp: true }]),
  ) as { [K in keyof P]: P[K] & { disableSignUp: true } };
}
