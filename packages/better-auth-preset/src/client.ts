/**
 * What a browser needs for social sign-in, apart from the server's options: importing it pulls
 * in nothing of better-auth's server side.
 *
 * A provider that is both a way to sign in and a connection to the person's data (Google, for
 * an app that reads their calendar) is configured on the server for signing in: the default scopes, and no
 * consent screen. The connection asks for more when it is made, through `linkSocial`'s
 * `scopes` and `additionalParams`, so signing in never shows the consent screen again.
 */

/**
 * Google's parameters for a connection that has to outlive the hour its access token lasts:
 * `access_type=offline` asks for a refresh token, and `prompt=consent` makes Google give one
 * even to an account that has agreed before. Pass as `linkSocial`'s `additionalParams`; never
 * for signing in.
 */
export const GOOGLE_OFFLINE_ACCESS = { access_type: "offline", prompt: "consent" } as const;

/**
 * The message for the `error` better-auth adds to `errorCallbackURL` when a social sign-in
 * fails, or `null` when there is none.
 *
 * `account_not_linked` (the provider's email matches a login that never connected it) and
 * `signup_disabled` (it matches nothing) get the same message, so the page does not tell a
 * stranger which addresses have logins.
 */
export function socialSignInError(
  code: string | null | undefined,
  provider = "That account",
): string | null {
  if (!code) return null;
  switch (code) {
    case "account_not_linked":
    case "signup_disabled":
      return `${provider} is not connected to a login here. Sign in with your password, then connect it.`;
    case "access_denied":
      return "Sign-in was cancelled.";
    default:
      return "Sign-in did not work. Try again, or use your password.";
  }
}
