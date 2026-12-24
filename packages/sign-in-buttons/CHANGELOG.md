# Changelog

## 0.2.0

**Breaking.** The package no longer contains Google's and Microsoft's logos. They are the
providers' trademarks, and a library is not the place to hand them on. Each app fetches them
from the providers itself.

- New command `sign-in-buttons-fetch [directory]` (default `public/sign-in`): downloads each
  provider's official logo from the provider's own address and checks it against a pinned
  checksum. Also `fetchLogos` from `@peterramsay/sign-in-buttons/fetch`.
- `SignInContent` needs `logoSrc`, and `ProviderLogo` needs `src`: where the app serves the
  fetched file.
- `SIGN_IN[provider]` has no `src` any more. It gains `file`, `url`, `sha256` and `guidelines`.

To update: run `pnpm exec sign-in-buttons-fetch`, commit the two files, and pass
`logoSrc="/sign-in/google-g-logo.png"` and `logoSrc="/sign-in/microsoft-symbol.svg"`.

## 0.1.0

First release. `SignInContent` and `ProviderLogo`: Google's "G" and Microsoft's logo, vendored
unchanged and inlined, with each provider's "Sign in with …" wording, for an app's own button.
Apple is not included yet.
