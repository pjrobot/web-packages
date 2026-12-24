# @peterramsay/better-auth-preset

Shared better-auth options for web apps with sign-up closed. Accounts are made by the app's own
scripts (`@peterramsay/auth-users`), never by a visitor.

```ts
import { closedAuth, closedSocial } from "@peterramsay/better-auth-preset";

export function createAuth(db: Database) {
  const config = env();
  return betterAuth({
    ...closedAuth({
      cookiePrefix: "myapp",
      minPasswordLength: MIN_PASSWORD_LENGTH,
      e2e: config.MYAPP_E2E,
    }),
    database: drizzleAdapter(db, { provider: "pg", schema }),
    secret: config.BETTER_AUTH_SECRET,
    baseURL: config.BETTER_AUTH_URL,
    trustedOrigins: config.BETTER_AUTH_TRUSTED_ORIGINS,
    session: { expiresIn: 60 * 60 * 24 * 90, updateAge: 60 * 60 * 24 },
    socialProviders: closedSocial({ google: { clientId, clientSecret } }),
    plugins: [nextCookies()],
  });
}
```

`closedAuth(options)` returns:

| Option                                | Why                                                                                                                                               |
| ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| `advanced.database.generateId: false` | Postgres's uuid defaults make the ids, as for every other table.                                                                                  |
| `advanced.cookiePrefix`               | Required. Cookies are scoped by host, not port, so two apps on localhost without their own prefix sign each other out.                            |
| `emailAndPassword`                    | On, with `disableSignUp` and the app's `minPasswordLength`.                                                                                       |
| `databaseHooks.user.create.before`    | `refuseUserCreation`: refuses a user insert made while handling any request except `createUserPaths`. The app's scripts, outside a request, pass. |
| `rateLimit: { enabled: false }`       | Only with `e2e: true`. Pass the app's e2e flag, which only `playwright.config.ts` sets.                                                           |
| `account.accountLinking`              | Explicit linking only (`disableImplicitLinking`), any email (`allowDifferentEmails`), and the app's `trustedProviders` (none by default).         |

`closedSocial(providers)` sets `disableSignUp: true` on each provider, which
`emailAndPassword.disableSignUp` does not cover.

The `disableSignUp` flags each close one way in. The hook guards the table itself, so a provider
or plugin added later cannot sign strangers up either. better-auth's admin plugin creates users
through `/admin/create-user`, so an app that uses it passes
`createUserPaths: ["/admin/create-user"]`; the plugin still requires an admin for that endpoint
over HTTP.

A social account reaches a login only once someone signed in to that login has connected it
(`linkSocial`). A Google account whose verified email happens to match a login gets
`account_not_linked`, so nobody gets in by owning an address; and the account connected need not
share the login's email. `trustedProviders` is for a provider whose ID tokens carry no
`email_verified`, such as Microsoft work accounts, which better-auth otherwise refuses to link
even on purpose.

An app that sets its own `advanced`, `account` or `databaseHooks` merges them with these instead
of spreading over them:

```ts
account: { ...preset.account, encryptOAuthTokens: true },
```

## Signing in with a provider that is also a connection

`@peterramsay/better-auth-preset/client` is the browser's half, and imports nothing of
better-auth's server.

When a provider is both a way to sign in and a connection to the person's data (Google, for an
app that reads their calendar), configure it on the server for signing in: no extra `scope`, no
`prompt`, no `accessType`. Ask for the rest when connecting:

```ts
import { GOOGLE_OFFLINE_ACCESS, socialSignInError } from "@peterramsay/better-auth-preset/client";

// Schedule page: connect the calendar, with a refresh token
authClient.linkSocial({
  provider: "google",
  scopes: [GOOGLE_CALENDAR_SCOPE],
  additionalParams: GOOGLE_OFFLINE_ACCESS,
  callbackURL: "/schedule",
});

// Login page: no consent screen
authClient.signIn.social({ provider: "google", callbackURL: "/", errorCallbackURL: "/login" });

// …and on /login, from ?error=
const message = socialSignInError(searchParams.get("error"), "That Google account");
```

Signing in keeps what connecting stored: better-auth updates the access token but leaves the
refresh token when the provider sends none, and never changes the stored scopes outside
`linkSocial`; Google's `include_granted_scopes` keeps the new access token's scopes whole.
`socialSignInError` gives `account_not_linked` and `signup_disabled` one message, so the page does
not tell a stranger which addresses have logins. Works with better-auth 1.6 and 1.7; the tests run 1.7.30 on its in-memory
adapter and go through better-auth's own request handler.
