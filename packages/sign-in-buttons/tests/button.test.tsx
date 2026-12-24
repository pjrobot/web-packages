import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { ProviderLogo, SignInContent } from "../src/index.js";

const html = (el: React.ReactElement) => renderToStaticMarkup(el);

describe("SignInContent", () => {
  it("is the app's copy of the logo, hidden from screen readers, and the provider's label", () => {
    // toContain: React puts a preload hint for the image ahead of it.
    expect(
      html(<SignInContent provider="google" logoSrc="/sign-in/google-g-logo.png" />),
    ).toContain(
      `<img src="/sign-in/google-g-logo.png" alt="" width="20" height="20" draggable="false" style="flex-shrink:0"/><span>Sign in with Google</span>`,
    );
    expect(html(<SignInContent provider="microsoft" logoSrc="/m.svg" />)).toContain(
      "<span>Sign in with Microsoft</span>",
    );
  });

  it("passes the logo size on", () => {
    expect(html(<SignInContent provider="microsoft" logoSrc="/m.svg" logoSize={24} />)).toContain(
      'width="24" height="24"',
    );
  });
});

describe("ProviderLogo", () => {
  it("keeps the logo's proportions", () => {
    expect(html(<ProviderLogo provider="google" src="/g.png" size={204} />)).toContain(
      'width="200" height="204"',
    );
  });
});
