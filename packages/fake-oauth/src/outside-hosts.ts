/**
 * Sends the app server's requests for Google and Microsoft to their stand-ins. Load it only in
 * the e2e server, by `NODE_OPTIONS="--import @peterramsay/fake-oauth/outside-hosts"` in
 * `playwright.config.ts`, with `E2E_FAKE_GOOGLE_URL` and/or `E2E_FAKE_MICROSOFT_URL` set: nothing
 * in the app knows about it, and the image never loads it.
 *
 * better-auth's providers name the real endpoints themselves, as does the app's own API code,
 * so the swap is made under all of them, at `fetch`. Every other request goes through
 * untouched.
 */
import { atFake, FAKE_URL_VARIABLES } from "./hosts.js";

const fakes = new Map<string, string>();
for (const [variable, hosts] of Object.entries(FAKE_URL_VARIABLES)) {
  const fake = process.env[variable];
  if (fake) for (const host of hosts) fakes.set(host, fake);
}

const real = globalThis.fetch;
globalThis.fetch = (input, init) => {
  const url = new URL(input instanceof Request ? input.url : String(input));
  const fake = fakes.get(url.hostname);
  if (!fake) return real(input, init);
  const to = atFake(url, fake);
  return real(input instanceof Request ? new Request(to, input) : to, init);
};
