/**
 * A stand-in for Google's OAuth: the consent page (already agreed to), the token endpoint and
 * the signing keys. The app adds Google's APIs it uses as routes, checking `authorized`.
 *
 * It checks what Google checks, so a broken flow fails here rather than passing: the client
 * id and secret, the redirect URI, PKCE, a code used once, a current bearer token. And it hands
 * out what Google hands out:
 *
 * - A refresh token only with `access_type=offline`, and only the first time an account agrees
 *   unless `prompt=consent` asks again. Signing in without them gets none.
 * - With `include_granted_scopes=true` (better-auth's default) the scopes the account granted
 *   before, as well as those asked for now.
 *
 * Hosts are path prefixes: `/accounts.google.com/…`, `/oauth2.googleapis.com/…`,
 * `/www.googleapis.com/…`.
 */
import { randomUUID } from "node:crypto";

import type { FakeProvider, FakeReply, FakeRequest, Grant } from "./serve.js";
import { bearerOf, redirectBack, reply } from "./serve.js";
import { clientOf, idToken, JWK, pkceMatches } from "./tokens.js";

export interface GoogleIdentity {
  sub: string;
  email: string;
  name?: string;
  /** True unless set: Google's accounts have verified addresses. */
  email_verified?: boolean;
}

export interface FakeGoogleOptions {
  client: { id: string; secret: string };
  /** Who is signed in at Google after each reset. */
  identity: GoogleIdentity;
}

interface Asked {
  challenge: string;
  redirectUri: string;
  scopes: string[];
  identity: GoogleIdentity;
  offline: boolean;
  consent: boolean;
  includeGranted: boolean;
}

export function fakeGoogle(options: FakeGoogleOptions): FakeProvider<GoogleIdentity> {
  let identity = options.identity;
  let codes = new Map<string, Asked>();
  let accessTokens = new Set<string>();
  let refreshTokens = new Map<string, string>();
  /** Per account (`sub`): the scopes granted, and whether it has had offline access. */
  let granted = new Map<string, { scopes: Set<string>; offline: boolean }>();
  let grants: Grant[] = [];
  let authorizations: Record<string, string>[] = [];

  function newAccessToken(): string {
    const token = `ya29.e2e-${randomUUID()}`;
    accessTokens.add(token);
    return token;
  }

  function authorize(req: FakeRequest): FakeReply {
    const q = req.url.searchParams;
    authorizations.push(Object.fromEntries(q));
    if (q.get("client_id") !== options.client.id) return reply(400, { error: "invalid_client" });
    if (q.get("response_type") !== "code" || q.get("code_challenge_method") !== "S256") {
      return reply(400, { error: "invalid_request" });
    }
    const redirectUri = q.get("redirect_uri") ?? "";
    const code = `e2e-code-${randomUUID()}`;
    codes.set(code, {
      challenge: q.get("code_challenge") ?? "",
      redirectUri,
      scopes: (q.get("scope") ?? "").split(" ").filter(Boolean),
      identity,
      offline: q.get("access_type") === "offline",
      consent: (q.get("prompt") ?? "").split(" ").includes("consent"),
      includeGranted: q.get("include_granted_scopes") === "true",
    });
    return redirectBack(redirectUri, {
      code,
      state: q.get("state") ?? "",
      scope: q.get("scope") ?? "",
    });
  }

  function token(req: FakeRequest): FakeReply {
    const form = new URLSearchParams(req.body);
    const grantType = form.get("grant_type") ?? "";
    grants.push({ grant_type: grantType });
    const client = clientOf(form, req.headers.authorization);
    if (client.id !== options.client.id || client.secret !== options.client.secret) {
      return reply(401, { error: "invalid_client" });
    }
    if (grantType === "authorization_code") {
      const code = form.get("code") ?? "";
      const asked = codes.get(code);
      codes.delete(code);
      if (
        !asked ||
        asked.redirectUri !== form.get("redirect_uri") ||
        !pkceMatches(form.get("code_verifier") ?? "", asked.challenge)
      ) {
        return reply(400, { error: "invalid_grant" });
      }
      const who = asked.identity;
      const before = granted.get(who.sub) ?? { scopes: new Set<string>(), offline: false };
      const scope = [...new Set([...(asked.includeGranted ? before.scopes : []), ...asked.scopes])];
      const refresh =
        asked.offline && (asked.consent || !before.offline) ? `1//e2e-${randomUUID()}` : undefined;
      granted.set(who.sub, {
        scopes: new Set([...before.scopes, ...asked.scopes]),
        offline: before.offline || asked.offline,
      });
      if (refresh) refreshTokens.set(refresh, scope.join(" "));
      return reply(200, {
        access_token: newAccessToken(),
        expires_in: 3599,
        ...(refresh ? { refresh_token: refresh } : {}),
        scope: scope.join(" "),
        token_type: "Bearer",
        id_token: idToken({
          iss: "https://accounts.google.com",
          aud: options.client.id,
          sub: who.sub,
          email: who.email,
          email_verified: who.email_verified ?? true,
          name: who.name ?? who.email,
        }),
      });
    }
    if (grantType === "refresh_token") {
      const scope = refreshTokens.get(form.get("refresh_token") ?? "");
      if (scope === undefined) return reply(400, { error: "invalid_grant" });
      // as Google: a new access token, and the refresh token is kept
      return reply(200, {
        access_token: newAccessToken(),
        expires_in: 3599,
        scope,
        token_type: "Bearer",
      });
    }
    return reply(400, { error: "unsupported_grant_type" });
  }

  return {
    handle(req) {
      if (req.path === "/accounts.google.com/o/oauth2/v2/auth") return authorize(req);
      if (req.path === "/www.googleapis.com/oauth2/v3/certs") return reply(200, { keys: [JWK] });
      if (req.path === "/oauth2.googleapis.com/token" && req.method === "POST") return token(req);
      return undefined;
    },
    authorized(req) {
      const bearer = bearerOf(req);
      return Boolean(bearer && accessTokens.has(bearer));
    },
    reset() {
      identity = options.identity;
      codes = new Map();
      accessTokens = new Set();
      refreshTokens = new Map();
      granted = new Map();
      grants = [];
      authorizations = [];
    },
    expire() {
      accessTokens = new Set();
    },
    grants: () => grants,
    authorizations: () => authorizations,
    signInAs(next) {
      identity = next;
    },
  };
}
