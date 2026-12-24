/**
 * The real hosts each stand-in answers for, as path prefixes. Kept apart from the stand-ins so
 * the `fetch` preload can read them without generating a signing key in the app's server.
 */
export const GOOGLE_HOSTS = [
  "accounts.google.com",
  "oauth2.googleapis.com",
  "www.googleapis.com",
] as const;

export const MICROSOFT_HOSTS = ["login.microsoftonline.com", "graph.microsoft.com"] as const;

/** Each stand-in's address, by the environment variable the preload reads it from. */
export const FAKE_URL_VARIABLES = {
  E2E_FAKE_GOOGLE_URL: GOOGLE_HOSTS,
  E2E_FAKE_MICROSOFT_URL: MICROSOFT_HOSTS,
} as const;

/** `https://graph.microsoft.com/v1.0/me` at the fake `http://localhost:3330` → `http://localhost:3330/graph.microsoft.com/v1.0/me`. */
export function atFake(real: URL, fake: string): URL {
  return new URL(`/${real.hostname}${real.pathname}${real.search}`, fake);
}
