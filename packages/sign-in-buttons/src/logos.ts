/**
 * The two providers: the wording each one's guidelines give, and where its official logo is
 * published. The logos are trademarks of Google and Microsoft. This package holds neither
 * file: `sign-in-buttons-fetch` downloads them from these addresses into the app.
 */
export type SignInProvider = "google" | "microsoft";

export interface Logo {
  /** The label the provider's guidelines give. */
  label: string;
  /** width / height of the logo file. */
  aspect: number;
  /** The name the fetched file is saved under. */
  file: string;
  /** Where the provider publishes the file. */
  url: string;
  /** SHA-256 of the file as published on 2026-12-22, so that a different file is noticed. */
  sha256: string;
  /** The provider's page that describes how the logo may be used. */
  guidelines: string;
}

export const SIGN_IN: Record<SignInProvider, Logo> = {
  // Google's standalone "G", 200 × 204.
  google: {
    label: "Sign in with Google",
    aspect: 200 / 204,
    file: "google-g-logo.png",
    url: "https://developers.google.com/static/identity/images/g-logo.png",
    sha256: "d1ce9c2af0b10a7333abc99bc706f9a6a199e5b65bf3e3009624f076b8638e6a",
    guidelines: "https://developers.google.com/identity/branding-guidelines",
  },
  // Microsoft's 19 px symbol, a 21 × 21 viewBox with a 1-unit margin.
  microsoft: {
    label: "Sign in with Microsoft",
    aspect: 1,
    file: "microsoft-symbol.svg",
    url: "https://learn.microsoft.com/en-us/entra/identity-platform/media/howto-add-branding-in-apps/ms-symbollockup_mssymbol_19.svg",
    sha256: "929f48f88c8ca7f3f5d294be47ec4caf51acc28ac25340c19a903125d7ecd84a",
    guidelines:
      "https://learn.microsoft.com/en-us/entra/identity-platform/howto-add-branding-in-apps",
  },
};
