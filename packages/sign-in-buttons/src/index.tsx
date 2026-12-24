/**
 * What goes inside an app's own sign-in button for a provider: the provider's official logo
 * and the wording its guidelines give. The button itself (shape, size, fill, border, text
 * colour) is the app's, so every provider's button on a page matches the app's other buttons.
 *
 * The logos are not in this package. `sign-in-buttons-fetch` downloads them from Google and
 * Microsoft into the app, and the app passes each one's address in as `logoSrc`.
 */
import { SIGN_IN, type SignInProvider } from "./logos.js";

export { type Logo, SIGN_IN, type SignInProvider } from "./logos.js";

/**
 * The provider's logo, `size` CSS pixels tall, its own proportions kept. `src` is where the
 * app serves the fetched file. Decorative (`alt=""`): the label beside it names the button.
 */
export function ProviderLogo({
  provider,
  src,
  size = 20,
}: {
  provider: SignInProvider;
  src: string;
  size?: number;
}) {
  return (
    <img
      src={src}
      alt=""
      width={Math.round(size * SIGN_IN[provider].aspect)}
      height={size}
      draggable={false}
      style={{ flexShrink: 0 }}
    />
  );
}

/**
 * The logo and the label, to put in the app's button, which should lay its children out in a
 * row with a gap (`inline-flex items-center gap-3`).
 */
export function SignInContent({
  provider,
  logoSrc,
  logoSize,
}: {
  provider: SignInProvider;
  logoSrc: string;
  logoSize?: number;
}) {
  return (
    <>
      <ProviderLogo
        provider={provider}
        src={logoSrc}
        {...(logoSize === undefined ? {} : { size: logoSize })}
      />
      <span>{SIGN_IN[provider].label}</span>
    </>
  );
}
