# @peterramsay/fake-oauth

Stand-ins for Google's and Microsoft's OAuth, for an app's end-to-end suite. Each is a small
HTTP server that checks what the real provider checks (client id and secret, redirect URI, PKCE,
a code used once, a current bearer token), agrees at once instead of showing a consent page,
and signs its ID tokens with a key it publishes where the provider publishes its own.

The provider APIs an app uses (a calendar, Graph) are its own routes on the same server.

## A stand-in

```ts
// e2e/fake-google.ts, started by playwright.config.ts's webServer
import { fakeGoogle, reply, serve } from "@peterramsay/fake-oauth";

const google = fakeGoogle({ client: GOOGLE_CLIENT, identity: GOOGLE_ACCOUNT });
serve({
  port: FAKE_GOOGLE_PORT,
  provider: google,
  routes(req) {
    if (!req.path.startsWith("/www.googleapis.com/calendar/v3")) return undefined;
    if (!google.authorized(req)) return reply(401, { error: { code: 401 } });
    // …the app's calendar
  },
  reset: () => {
    /* the app's own state back to the start */
  },
});
```

`fakeMicrosoft({ client: { id, secret, tenant }, identity: { oid, email } })` is the same for a
single-tenant Microsoft app.

Each real host is a path prefix at the stand-in: `https://oauth2.googleapis.com/token` is
`<fake>/oauth2.googleapis.com/token`.

## Reaching it

The app's server, through a `fetch` preload that only the suite loads:

```ts
// playwright.config.ts, the app's webServer env
NODE_OPTIONS: "--import @peterramsay/fake-oauth/outside-hosts",
E2E_FAKE_GOOGLE_URL: FAKE_GOOGLE_URL,
E2E_FAKE_MICROSOFT_URL: FAKE_MICROSOFT_URL,
```

The browser, through a Playwright route:

```ts
import { control, routeToFake } from "@peterramsay/fake-oauth";

await routeToFake(page, "accounts.google.com", FAKE_GOOGLE_URL);
```

## Control endpoints

`control(fakeUrl, path, body?)` calls them from a spec.

| Endpoint             | Does                                                                     |
| -------------------- | ------------------------------------------------------------------------ |
| `/__reset`           | Forgets every code, token and grant; the default identity signs in again |
| `/__grants`          | The token requests since the reset, `[{ grant_type }]`                   |
| `/__authorizations`  | The query of each authorisation request since the reset                  |
| `/__expire`          | Refuses the access tokens given so far, as an hour later                 |
| `POST /__sign-in-as` | Who the provider says is signing in from now on, until the reset         |

## What it hands out

Google: a refresh token only with `access_type=offline`, and after an account's first time only
with `prompt=consent`; with `include_granted_scopes=true`, the scopes granted before as well.
So signing in (no offline access) and connecting (offline, consent) differ as they do at Google.

Microsoft: a refresh token every time, and a new one on each refresh. The ID token has `iss`,
`tid` and `oid` for one tenant and, as from a work account, no `email_verified`.
