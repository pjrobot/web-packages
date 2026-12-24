# Changelog

## 0.2.0

Social accounts are linked only on purpose. `closedAuth` now sets `account.accountLinking`:
`disableImplicitLinking` (a Google or Apple account whose verified email matches a login no
longer gets in unless that login connected it), `allowDifferentEmails`, and a new
`trustedProviders` option, empty by default. An app that relied on better-auth's default, which
links by email, no longer links that way. An app that sets its own `account` options now merges
them with the preset's.

New `./client` entry for the browser: `GOOGLE_OFFLINE_ACCESS`, the `linkSocial` parameters that
get a refresh token, so the provider itself can be configured for signing in without a consent
screen; and `socialSignInError`, the login page's message for better-auth's OAuth error codes.

## 0.1.1

Exports `HookContext`. A consumer whose `tsc` emits declarations failed with TS4023 on any
exported value holding `refuseUserCreation`'s guard.

## 0.1.0

First release. `closedAuth` holds the options each app otherwise sets in its own
`server/auth.ts`: database-made ids, sign-up closed, the password floor and the e2e rate-limit
switch, plus a cookie prefix, which is required. `refuseUserCreation` refuses a user insert made
while handling a request, except on the paths it is given; inserts from outside a request pass,
so an app's scripts need no admin endpoint. `closedSocial` sets `disableSignUp` on every social
provider.
