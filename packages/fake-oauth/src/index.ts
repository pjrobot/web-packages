/**
 * Stand-ins for OAuth providers, for an app's end-to-end suite: Google and Microsoft (one
 * tenant), each a small HTTP server that checks what the real one checks and agrees at once.
 * The app adds the provider APIs it uses as routes. See README.md.
 */
export type { FakeablePage, FakeableRoute } from "./browser.js";
export { control, routeToFake } from "./browser.js";
export type { FakeGoogleOptions, GoogleIdentity } from "./google.js";
export { fakeGoogle } from "./google.js";
export { atFake, GOOGLE_HOSTS, MICROSOFT_HOSTS } from "./hosts.js";
export type { FakeMicrosoftOptions, MicrosoftIdentity } from "./microsoft.js";
export { fakeMicrosoft } from "./microsoft.js";
export type {
  FakeProvider,
  FakeReply,
  FakeRequest,
  Grant,
  Handler,
  ServeOptions,
} from "./serve.js";
export { bearerOf, redirectBack, reply, serve } from "./serve.js";
export { clientOf, idToken, JWK, pkceMatches } from "./tokens.js";
