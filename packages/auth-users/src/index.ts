/**
 * Create a password login and reset a forgotten password, for apps whose better-auth config
 * closes sign-up and sends no email.
 *
 * The reset also gives a password to an account that only ever signed in through Google or
 * Apple, and can be limited to some accounts.
 *
 * Both go through better-auth's own context rather than its endpoints. With
 * `emailAndPassword.disableSignUp` set, better-auth refuses `signUpEmail` in-process as well as
 * over HTTP; and `setUserPassword` needs a signed-in admin even in-process, which is exactly what
 * someone who has lost their password lacks. The steps are the endpoints' own, so the stored
 * hash stays in better-auth's format and its hooks still run.
 *
 * Reading the password, without ever taking it as an argument, is `@peterramsay/user-cli`'s job.
 */

/** An account, as better-auth's internal adapter returns it. */
export interface FoundUser {
  id: string;
  email: string;
  role?: string | null;
  [field: string]: unknown;
}

/**
 * The parts of better-auth's context these functions use. Narrower than `Auth["$context"]`,
 * whose type is tied to one config, so any better-auth instance fits, from 1.6 on.
 */
export interface PasswordContext {
  password: {
    hash(password: string): Promise<string>;
    config: { minPasswordLength: number; maxPasswordLength: number };
  };
  internalAdapter: {
    findUserByEmail(
      email: string,
      options?: { includeAccounts: boolean },
    ): Promise<{ user: FoundUser; accounts: { providerId: string }[] } | null>;
    createUser(
      user: { email: string; name: string; emailVerified: boolean } & Record<string, unknown>,
      source?: { method: string },
    ): Promise<{ id: string } | null>;
    linkAccount(account: {
      userId: string;
      providerId: string;
      accountId: string;
      password: string;
    }): Promise<unknown>;
    updatePassword(userId: string, password: string): Promise<unknown>;
    deleteUserSessions(userId: string): Promise<unknown>;
  };
}

/** A better-auth instance, or anything with its `$context`. */
export interface AuthLike {
  $context: Promise<PasswordContext>;
}

export type AccountErrorReason =
  "exists" | "unknown-email" | "too-short" | "too-long" | "not-allowed" | "not-created";

/**
 * Why an account could not be created or reset. The message is for a person at a terminal
 * (`@peterramsay/user-cli`'s `runCli` prints it); `reason` is for code. Neither ever contains
 * the password.
 */
export class AccountError extends Error {
  readonly reason: AccountErrorReason;
  constructor(reason: AccountErrorReason, message: string) {
    super(message);
    this.name = "AccountError";
    this.reason = reason;
  }
}

/** The form better-auth stores an email in: trimmed and lower-cased. */
export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

/** The length rule the app's own better-auth config enforces at sign-in and password change. */
function checkLength(ctx: PasswordContext, password: string): void {
  const { minPasswordLength: min, maxPasswordLength: max } = ctx.password.config;
  if (password.length < min) {
    throw new AccountError("too-short", `Password must be at least ${min} characters.`);
  }
  if (password.length > max) {
    throw new AccountError("too-long", `Password must be at most ${max} characters.`);
  }
}

export interface NewPasswordUser {
  email: string;
  name: string;
  password: string;
  /**
   * Further user columns, such as the admin plugin's `role`. Each must be a field better-auth
   * knows about (its schema or a plugin's); the adapter drops or refuses anything else.
   */
  fields?: Record<string, unknown>;
}

/**
 * Creates an account that signs in with email and password, its email already verified. Makes
 * the internal-adapter calls better-auth's sign-up route makes, hashing first, so a hashing
 * failure cannot leave a passwordless user behind.
 *
 * Throws {@link AccountError}: `exists` when the email is taken, `too-short` or `too-long`
 * against the config's password limits.
 */
export async function createPasswordUser(
  auth: AuthLike,
  user: NewPasswordUser,
): Promise<{ id: string }> {
  const ctx = await auth.$context;
  const email = normalizeEmail(user.email);
  if (await ctx.internalAdapter.findUserByEmail(email)) {
    throw new AccountError("exists", `${email} already exists.`);
  }
  checkLength(ctx, user.password);
  const hash = await ctx.password.hash(user.password);
  const created = await ctx.internalAdapter.createUser(
    { ...user.fields, email, name: user.name, emailVerified: true },
    // What the sign-up route passes; better-auth hands it to `user.validateUserInfo`.
    { method: "email-password" },
  );
  if (!created) {
    // A `user.create.before` database hook returned false.
    throw new AccountError("not-created", `${email} was not created: a database hook refused it.`);
  }
  await ctx.internalAdapter.linkAccount({
    userId: created.id,
    providerId: "credential",
    accountId: created.id,
    password: hash,
  });
  return { id: created.id };
}

export interface ResetPasswordOptions {
  /**
   * Which accounts may be reset this way, e.g. only admins. Called with the account before
   * anything is written; returning false throws `not-allowed`. Every account by default.
   */
  allow?: (user: FoundUser) => boolean;
}

/**
 * Sets a new password without knowing the old one: the forgotten-password path, for an app that
 * sends no email. An account that only ever signed in through a social provider gains a
 * password login. Then signs the account out everywhere: if the password had to be reset, any
 * session opened with the old one is suspect, and a reset that left it signed in would not
 * recover the account.
 *
 * Throws {@link AccountError}: `unknown-email`, `not-allowed`, `too-short` or `too-long`.
 */
export async function resetPassword(
  auth: AuthLike,
  email: string,
  password: string,
  options: ResetPasswordOptions = {},
): Promise<{ userId: string }> {
  const ctx = await auth.$context;
  const normalized = normalizeEmail(email);
  const found = await ctx.internalAdapter.findUserByEmail(normalized, { includeAccounts: true });
  if (!found) throw new AccountError("unknown-email", `${normalized} not found.`);
  if (options.allow && !options.allow(found.user)) {
    throw new AccountError("not-allowed", `${normalized} cannot be reset this way.`);
  }
  checkLength(ctx, password);
  const hash = await ctx.password.hash(password);
  const { id } = found.user;
  if (found.accounts.some((account) => account.providerId === "credential")) {
    await ctx.internalAdapter.updatePassword(id, hash);
  } else {
    await ctx.internalAdapter.linkAccount({
      userId: id,
      providerId: "credential",
      accountId: id,
      password: hash,
    });
  }
  await ctx.internalAdapter.deleteUserSessions(id);
  return { userId: id };
}

/** For `allow`: accounts whose `role` (the admin plugin's comma-separated list) includes `role`. */
export function hasRole(role: string): (user: FoundUser) => boolean {
  return (user) =>
    (user.role ?? "")
      .split(",")
      .map((r) => r.trim())
      .includes(role);
}
