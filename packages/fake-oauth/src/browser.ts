/**
 * The browser's half: a Playwright page's visits to a provider's sign-in or consent page go to
 * the stand-in, which agrees at once and redirects back to the app. Typed structurally so the
 * package does not depend on Playwright.
 */
import { atFake } from "./hosts.js";

/** The parts of Playwright's `Route` used here. */
export interface FakeableRoute {
  request(): { url(): string };
  fetch(options: { url: string; maxRedirects: number }): Promise<unknown>;
  fulfill(options: { response: never }): Promise<void>;
}

/** The part of Playwright's `Page` (or `BrowserContext`) used here. */
export interface FakeablePage {
  route(url: string, handler: (route: FakeableRoute) => Promise<void>): Promise<unknown>;
}

/**
 * Routes `https://<host>/**` to the stand-in at `fakeUrl`, for the provider's browser-facing
 * host: `accounts.google.com`, or `login.microsoftonline.com`.
 */
export async function routeToFake(page: FakeablePage, host: string, fakeUrl: string) {
  await page.route(`https://${host}/**`, async (route: FakeableRoute) => {
    const response = await route.fetch({
      url: atFake(new URL(route.request().url()), fakeUrl).toString(),
      maxRedirects: 0,
    });
    await route.fulfill({ response: response as never });
  });
}

/** Reads a stand-in's control endpoint (`/__grants`, `/__authorizations`, …) or posts to it. */
export async function control<T = unknown>(
  fakeUrl: string,
  path: string,
  body?: unknown,
): Promise<T> {
  const res = await fetch(
    `${fakeUrl}${path}`,
    body === undefined
      ? {}
      : {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(body),
        },
  );
  if (!res.ok) throw new Error(`stand-in answered ${res.status} for ${path}`);
  return (await res.json()) as T;
}
