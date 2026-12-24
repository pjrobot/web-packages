/**
 * A stand-in for the Microsoft identity platform, for an app registered in one tenant: the
 * sign-in and consent pages (already agreed to), the token endpoint and the signing keys. The
 * app adds the Graph routes it uses, checking `authorized`.
 *
 * It checks what Microsoft checks: the tenant in the path (`common` or another tenant is an
 * error, as for a single-tenant app), the client id and secret, the redirect URI, PKCE, a code
 * used once, a current bearer token. The ID token carries the claims better-auth checks for a
 * single tenant (`iss`, `tid`, `oid`) and, as from a real work account, no `email_verified`.
 *
 * Hosts are path prefixes: `/login.microsoftonline.com/…`, `/graph.microsoft.com/…`.
 */
import { randomUUID } from "node:crypto";

import type { FakeProvider, FakeReply, FakeRequest, Grant } from "./serve.js";
import { bearerOf, redirectBack, reply } from "./serve.js";
import { clientOf, idToken, JWK, pkceMatches } from "./tokens.js";

export interface MicrosoftIdentity {
  /** The object id: better-auth's account id for a single tenant. */
  oid: string;
  email: string;
  name?: string;
}

export interface FakeMicrosoftOptions {
  client: { id: string; secret: string; tenant: string };
  /** Who is signed in at Microsoft after each reset. */
  identity: MicrosoftIdentity;
}

interface Asked {
  challenge: string;
  redirectUri: string;
  scope: string;
  identity: MicrosoftIdentity;
}

export function fakeMicrosoft(options: FakeMicrosoftOptions): FakeProvider<MicrosoftIdentity> {
  const tenant = options.client.tenant;
  const issuer = `https://login.microsoftonline.com/${tenant}/v2.0`;
  let identity = options.identity;
  let codes = new Map<string, Asked>();
  let accessTokens = new Set<string>();
  let refreshTokens = new Set<string>();
  let grants: Grant[] = [];
  let authorizations: Record<string, string>[] = [];

  function tokens(scope: string, who: MicrosoftIdentity | undefined) {
    const access = `eyJ0eXAi.e2e-${randomUUID()}`;
    const refresh = `0.e2e-${randomUUID()}`;
    accessTokens.add(access);
    refreshTokens.add(refresh);
    return {
      token_type: "Bearer",
      scope,
      expires_in: 3599,
      access_token: access,
      // Microsoft hands over a new refresh token with each refresh, and the old one goes on
      // working until it expires
      refresh_token: refresh,
      ...(who
        ? {
            id_token: idToken({
              iss: issuer,
              aud: options.client.id,
              tid: tenant,
              oid: who.oid,
              sub: `e2e-sub-${who.oid}`,
              email: who.email,
              preferred_username: who.email,
              name: who.name ?? who.email,
              ver: "2.0",
            }),
          }
        : {}),
    };
  }

  function authorize(req: FakeRequest): FakeReply {
    const q = req.url.searchParams;
    authorizations.push(Object.fromEntries(q));
    if (q.get("client_id") !== options.client.id) {
      return reply(400, { error: "unauthorized_client" });
    }
    if (q.get("response_type") !== "code" || q.get("code_challenge_method") !== "S256") {
      return reply(400, { error: "invalid_request" });
    }
    const redirectUri = q.get("redirect_uri") ?? "";
    const code = `e2e-code-${randomUUID()}`;
    codes.set(code, {
      challenge: q.get("code_challenge") ?? "",
      redirectUri,
      scope: q.get("scope") ?? "",
      identity,
    });
    return redirectBack(redirectUri, { code, state: q.get("state") ?? "" });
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
      return reply(200, tokens(asked.scope, asked.identity));
    }
    if (grantType === "refresh_token") {
      if (!refreshTokens.has(form.get("refresh_token") ?? "")) {
        return reply(400, { error: "invalid_grant" });
      }
      return reply(200, tokens(form.get("scope") ?? "", undefined));
    }
    return reply(400, { error: "unsupported_grant_type" });
  }

  return {
    handle(req) {
      const login = /^\/login\.microsoftonline\.com\/([^/]+)\/(.+)$/.exec(req.path);
      if (!login) return undefined;
      if (login[1] !== tenant) return reply(400, { error: "invalid_request", tenant: login[1] });
      const endpoint = login[2];
      if (endpoint === "discovery/v2.0/keys") return reply(200, { keys: [JWK] });
      if (endpoint === "oauth2/v2.0/authorize") return authorize(req);
      if (endpoint === "oauth2/v2.0/token" && req.method === "POST") return token(req);
      return reply(404, { error: "not found" });
    },
    authorized(req) {
      const bearer = bearerOf(req);
      return Boolean(bearer && accessTokens.has(bearer));
    },
    reset() {
      identity = options.identity;
      codes = new Map();
      accessTokens = new Set();
      refreshTokens = new Set();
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
