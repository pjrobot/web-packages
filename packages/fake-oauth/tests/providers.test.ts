import { createHash, randomBytes } from "node:crypto";
import type { AddressInfo } from "node:net";

import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { control, fakeGoogle, fakeMicrosoft, reply, serve } from "../src/index.js";

const GOOGLE = { id: "g-client", secret: "g-secret" };
const JO = { sub: "sub-jo", email: "jo@example.test" };
const SAM = { sub: "sub-sam", email: "sam@example.test" };
const MICROSOFT = { id: "m-client", secret: "m-secret", tenant: "tenant-1" };
const REDIRECT = "http://localhost:3000/api/auth/callback/x";

const google = fakeGoogle({ client: GOOGLE, identity: JO });
const googleServer = serve({
  port: 0,
  provider: google,
  // an app route, as an app that reads the calendar adds Google Calendar
  routes: (req) =>
    req.path === "/www.googleapis.com/calendar/v3/users/me/calendarList"
      ? google.authorized(req)
        ? reply(200, { items: [] })
        : reply(401, {})
      : undefined,
});
const microsoftServer = serve({
  port: 0,
  provider: fakeMicrosoft({ client: MICROSOFT, identity: { oid: "oid-1", email: "w@corp.test" } }),
});
const urlOf = (server: typeof googleServer) =>
  `http://localhost:${(server.address() as AddressInfo).port}`;
let G: string;
let M: string;

beforeAll(async () => {
  await Promise.all(
    [googleServer, microsoftServer].map(
      (s) => new Promise<void>((done) => (s.listening ? done() : s.once("listening", done))),
    ),
  );
  G = urlOf(googleServer);
  M = urlOf(microsoftServer);
});
afterAll(() => {
  googleServer.close();
  microsoftServer.close();
});

function pkce() {
  const verifier = randomBytes(32).toString("base64url");
  return { verifier, challenge: createHash("sha256").update(verifier).digest("base64url") };
}

/** The authorisation request, as better-auth makes it; returns the code. */
async function authorize(base: string, path: string, params: Record<string, string>) {
  const { verifier, challenge } = pkce();
  const q = new URLSearchParams({
    response_type: "code",
    client_id: params.client_id ?? GOOGLE.id,
    redirect_uri: REDIRECT,
    state: "s",
    code_challenge: challenge,
    code_challenge_method: "S256",
    ...params,
  });
  const res = await fetch(`${base}${path}?${q}`, { redirect: "manual" });
  const location = res.headers.get("location");
  return {
    status: res.status,
    code: location ? new URL(location).searchParams.get("code") : null,
    verifier,
  };
}

async function exchange(
  base: string,
  path: string,
  client: { id: string; secret: string },
  form: Record<string, string>,
) {
  const res = await fetch(`${base}${path}`, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: client.id,
      client_secret: client.secret,
      redirect_uri: REDIRECT,
      ...form,
    }),
  });
  return { status: res.status, body: (await res.json()) as Record<string, string> };
}

const AUTH = "/accounts.google.com/o/oauth2/v2/auth";
const TOKEN = "/oauth2.googleapis.com/token";

async function googleRoundTrip(params: Record<string, string>) {
  const { code, verifier } = await authorize(G, AUTH, params);
  return exchange(G, TOKEN, GOOGLE, {
    grant_type: "authorization_code",
    code: code ?? "",
    code_verifier: verifier,
  });
}

function claims(jwt: string) {
  return JSON.parse(Buffer.from(jwt.split(".")[1] ?? "", "base64url").toString()) as Record<
    string,
    unknown
  >;
}

describe("fakeGoogle", () => {
  beforeEach(async () => {
    await control(G, "/__reset");
  });

  it("gives a refresh token for offline access, and again only with prompt=consent", async () => {
    const link = { scope: "openid email calendar", access_type: "offline", prompt: "consent" };
    expect((await googleRoundTrip(link)).body.refresh_token).toBeTruthy();
    expect(
      (await googleRoundTrip({ scope: "openid email", access_type: "offline" })).body.refresh_token,
    ).toBeUndefined();
    expect((await googleRoundTrip({ scope: "openid email" })).body.refresh_token).toBeUndefined();
    expect((await googleRoundTrip(link)).body.refresh_token).toBeTruthy();
  });

  it("gives the first offline request a refresh token without prompt=consent", async () => {
    expect(
      (await googleRoundTrip({ scope: "openid", access_type: "offline" })).body.refresh_token,
    ).toBeTruthy();
  });

  it("keeps earlier scopes with include_granted_scopes", async () => {
    await googleRoundTrip({ scope: "openid calendar", access_type: "offline", prompt: "consent" });
    const signIn = await googleRoundTrip({ scope: "openid email", include_granted_scopes: "true" });
    expect(signIn.body.scope?.split(" ").sort()).toEqual(["calendar", "email", "openid"]);
    const narrow = await googleRoundTrip({ scope: "openid email" });
    expect(narrow.body.scope).toBe("openid email");
  });

  it("signs the ID token for whoever is signed in, until the reset", async () => {
    expect(claims((await googleRoundTrip({ scope: "openid" })).body.id_token ?? "")).toMatchObject({
      sub: JO.sub,
      email: JO.email,
      email_verified: true,
      aud: GOOGLE.id,
    });
    await control(G, "/__sign-in-as", SAM);
    expect(claims((await googleRoundTrip({ scope: "openid" })).body.id_token ?? "").sub).toBe(
      SAM.sub,
    );
    await control(G, "/__reset");
    expect(claims((await googleRoundTrip({ scope: "openid" })).body.id_token ?? "").sub).toBe(
      JO.sub,
    );
  });

  it("refuses a wrong client, a reused code and a wrong verifier", async () => {
    expect((await authorize(G, AUTH, { client_id: "other" })).status).toBe(400);
    const { code, verifier } = await authorize(G, AUTH, { scope: "openid" });
    const form = { grant_type: "authorization_code", code: code ?? "", code_verifier: verifier };
    expect((await exchange(G, TOKEN, { ...GOOGLE, secret: "nope" }, form)).status).toBe(401);
    // the failed attempt above was refused before the code was looked at
    expect((await exchange(G, TOKEN, GOOGLE, { ...form, code_verifier: "wrong" })).status).toBe(
      400,
    );
    expect((await exchange(G, TOKEN, GOOGLE, form)).status).toBe(400);
  });

  it("records grants and authorisations, and expires access tokens", async () => {
    const { body } = await googleRoundTrip({ scope: "openid", prompt: "consent" });
    const list = `${G}/www.googleapis.com/calendar/v3/users/me/calendarList`;
    const read = () => fetch(list, { headers: { authorization: `Bearer ${body.access_token}` } });
    expect((await read()).status).toBe(200);
    await control(G, "/__expire");
    expect((await read()).status).toBe(401);
    expect(await control(G, "/__grants")).toEqual([{ grant_type: "authorization_code" }]);
    const [asked] = await control<Record<string, string>[]>(G, "/__authorizations");
    expect(asked).toMatchObject({ scope: "openid", prompt: "consent" });
  });

  it("refreshes with a refresh token it gave", async () => {
    const { body } = await googleRoundTrip({ scope: "openid", access_type: "offline" });
    const refreshed = await exchange(G, TOKEN, GOOGLE, {
      grant_type: "refresh_token",
      refresh_token: body.refresh_token ?? "",
    });
    expect(refreshed.status).toBe(200);
    expect(refreshed.body.refresh_token).toBeUndefined();
    expect(
      (await exchange(G, TOKEN, GOOGLE, { grant_type: "refresh_token", refresh_token: "made-up" }))
        .status,
    ).toBe(400);
  });
});

describe("fakeMicrosoft", () => {
  const AUTHZ = `/login.microsoftonline.com/${MICROSOFT.tenant}/oauth2/v2.0/authorize`;
  const TOK = `/login.microsoftonline.com/${MICROSOFT.tenant}/oauth2/v2.0/token`;

  it("answers only its own tenant", async () => {
    const res = await fetch(`${M}/login.microsoftonline.com/common/oauth2/v2.0/authorize`);
    expect(res.status).toBe(400);
  });

  it("signs a single-tenant ID token without email_verified", async () => {
    const { code, verifier } = await authorize(M, AUTHZ, {
      client_id: MICROSOFT.id,
      scope: "openid offline_access",
    });
    const { body } = await exchange(M, TOK, MICROSOFT, {
      grant_type: "authorization_code",
      code: code ?? "",
      code_verifier: verifier,
    });
    const c = claims(body.id_token ?? "");
    expect(c).toMatchObject({
      tid: MICROSOFT.tenant,
      oid: "oid-1",
      iss: `https://login.microsoftonline.com/${MICROSOFT.tenant}/v2.0`,
    });
    expect("email_verified" in c).toBe(false);
    expect(body.refresh_token).toBeTruthy();
  });

  it("serves its keys", async () => {
    const res = await fetch(
      `${M}/login.microsoftonline.com/${MICROSOFT.tenant}/discovery/v2.0/keys`,
    );
    expect(((await res.json()) as { keys: { kid: string }[] }).keys[0]?.kid).toBe("e2e-key");
  });
});
