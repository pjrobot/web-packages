import { afterAll, describe, expect, it, vi } from "vitest";

import { type FakeableRoute, routeToFake } from "../src/browser.js";

describe("outside-hosts", () => {
  const seen: string[] = [];
  vi.stubGlobal("fetch", async (input: Request | string | URL) => {
    seen.push(input instanceof Request ? input.url : String(input));
    return new Response("{}");
  });
  vi.stubEnv("E2E_FAKE_GOOGLE_URL", "http://localhost:3320");
  vi.stubEnv("E2E_FAKE_MICROSOFT_URL", "");
  afterAll(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it("sends a configured provider's hosts to its stand-in and leaves the rest", async () => {
    await import("../src/outside-hosts.js");
    await fetch("https://oauth2.googleapis.com/token?x=1");
    await fetch(new Request("https://www.googleapis.com/calendar/v3/users/me/calendarList"));
    await fetch("https://graph.microsoft.com/v1.0/me");
    await fetch("https://example.test/");
    expect(seen).toEqual([
      "http://localhost:3320/oauth2.googleapis.com/token?x=1",
      "http://localhost:3320/www.googleapis.com/calendar/v3/users/me/calendarList",
      "https://graph.microsoft.com/v1.0/me",
      "https://example.test/",
    ]);
  });
});

describe("routeToFake", () => {
  it("fetches the same path at the stand-in, without following its redirect", async () => {
    const calls: unknown[] = [];
    const page = {
      async route(url: string, handler: (route: FakeableRoute) => Promise<void>) {
        calls.push(url);
        await handler({
          request: () => ({ url: () => "https://accounts.google.com/o/oauth2/v2/auth?a=1" }),
          fetch: async (options: unknown) => {
            calls.push(options);
            return "response";
          },
          fulfill: async (options: unknown) => {
            calls.push(options);
          },
        } as never);
      },
    };
    await routeToFake(page, "accounts.google.com", "http://localhost:3320");
    expect(calls).toEqual([
      "https://accounts.google.com/**",
      { url: "http://localhost:3320/accounts.google.com/o/oauth2/v2/auth?a=1", maxRedirects: 0 },
      { response: "response" },
    ]);
  });
});
