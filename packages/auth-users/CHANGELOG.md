# Changelog

## 0.1.0

First release. `createPasswordUser` and `resetPassword`. On a reset, a social-only account
gains a password login, and `allow` (with `hasRole`) limits which accounts can be reset. The
password limits come from the app's better-auth config rather than a
parameter, and failures are an `AccountError` with a `reason`.
