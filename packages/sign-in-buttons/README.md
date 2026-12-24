# @peterramsay/sign-in-buttons

What goes inside an app's own "Sign in with …" button: the wording each provider's guidelines
give, and the provider's official logo at the right proportions. The button itself is the
app's, so a page's provider buttons match each other and the app.

The logos are not in this package. They are trademarks of Google and Microsoft, so each app
fetches them from the providers itself:

```sh
pnpm exec sign-in-buttons-fetch            # writes public/sign-in/
```

```text
public/sign-in/google-g-logo.png: written
public/sign-in/microsoft-symbol.svg: written
```

Commit the two files. The command downloads each from the provider's own address and compares
it with a checksum pinned in this package; a file that differs is not written, because the
provider has changed its logo or moved it and someone should look first. Run it again at any
time to check the files; it downloads nothing when they are right.

```tsx
import { SignInContent } from "@peterramsay/sign-in-buttons";

<Button onClick={() => authClient.signIn.social({ provider: "google" })} className="gap-3">
  <SignInContent provider="google" logoSrc="/sign-in/google-g-logo.png" />
</Button>;
```

- `SignInContent({ provider, logoSrc, logoSize = 20 })`: the logo and a `<span>` with "Sign in
  with Google" or "Sign in with Microsoft". The button should lay them out in a row with a gap.
- `ProviderLogo({ provider, src, size = 20 })`: the logo alone, `alt=""`, proportions kept.
- `SIGN_IN[provider]`: the label, the file name, and where the logo comes from.
- `fetchLogos(directory)` from `@peterramsay/sign-in-buttons/fetch`: what the command runs.

## The guidelines, and where this departs from them

The logos are used under each provider's branding guidelines for a sign-in button:
[Google's](https://developers.google.com/identity/branding-guidelines) and
[Microsoft's](https://learn.microsoft.com/en-us/entra/identity-platform/howto-add-branding-in-apps).
They are not covered by this package's MIT licence.

Kept: each provider's logo, unaltered, in its own colours; their wording. Google asks that the
G sit on a light, dark or neutral background, and that its button be at least as prominent as
any other provider's.

Departed from: Google's guidelines also give the button's fill, stroke and text colours (white,
`#131314` or `#F2F2F2`) and the font (Google Sans), and Microsoft's its own button artwork. Here
the app's button supplies all of those, by choice, so the buttons look like the app's. An app
going through Google's brand verification would use Google's colours.
