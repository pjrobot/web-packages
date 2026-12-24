/**
 * The HTTP side of a stand-in: one Node server per provider, its OAuth endpoints first, then
 * the app's own routes for the provider's API (a calendar, Graph), and the control endpoints a
 * spec calls between steps. None of the control endpoints exist at the real provider.
 */
import type { IncomingHttpHeaders, Server } from "node:http";
import { createServer } from "node:http";

export interface FakeRequest {
  method: string;
  url: URL;
  /** `url.pathname`; for a provider's own host, `/<host>/…`. */
  path: string;
  headers: IncomingHttpHeaders;
  /** The body as text; a form or JSON, as the endpoint expects. */
  body: string;
}

export interface FakeReply {
  status: number;
  /** Sent as JSON, unless `status` is a redirect or 204. */
  body?: unknown;
  headers?: Record<string, string>;
}

/** Answers a request, or returns `undefined` when the path is not its own. */
export type Handler = (req: FakeRequest) => FakeReply | undefined;

/** A token request, as recorded for `/__grants`. */
export interface Grant {
  grant_type: string;
}

/** What a provider stand-in gives the server, and the app's routes. */
export interface FakeProvider<Identity extends object = object> {
  /** The provider's OAuth endpoints. */
  handle: Handler;
  /** Whether the request carries a current access token: for the app's API routes. */
  authorized(req: FakeRequest): boolean;
  /** Forgets every code and token, and signs the default identity back in. */
  reset(): void;
  /** Refuses the access tokens given so far, as the provider does once one is an hour old. */
  expire(): void;
  /** The token requests since the last reset. */
  grants(): Grant[];
  /** The query of each authorisation request since the last reset. */
  authorizations(): Record<string, string>[];
  /** Who the provider says is signing in from now on, until the next reset. */
  signInAs(identity: Identity): void;
}

export interface ServeOptions {
  port: number;
  provider: FakeProvider;
  /** The app's own routes for the provider's API; checked after the OAuth endpoints. */
  routes?: Handler;
  /** Puts the app's own state back; called by `/__reset` after the provider's. */
  reset?: () => void;
}

/** JSON reply helper for routes. */
export const reply = (status: number, body?: unknown, headers?: Record<string, string>) =>
  ({ status, body, ...(headers ? { headers } : {}) }) satisfies FakeReply;

/**
 * Starts the stand-in on every address (in CI "localhost" can be ::1 alone). Control endpoints:
 *
 * - `/__reset`: the provider's and the app's state back to the start.
 * - `/__grants`: the token requests since the reset, `[{ grant_type }]`.
 * - `/__authorizations`: the query of each authorisation request since the reset.
 * - `/__expire`: refuse the access tokens given so far.
 * - `POST /__sign-in-as` with a JSON identity: who signs in next, until the reset.
 */
export function serve(options: ServeOptions): Server {
  const { provider } = options;
  const server = createServer((req, res) => {
    let body = "";
    req.on("data", (chunk) => {
      body += chunk;
    });
    req.on("end", () => {
      const url = new URL(req.url ?? "/", "http://localhost");
      const request: FakeRequest = {
        method: req.method ?? "GET",
        url,
        path: url.pathname,
        headers: req.headers,
        body,
      };
      const answer = control(request) ??
        provider.handle(request) ??
        options.routes?.(request) ?? { status: 404, body: { error: "not found" } };
      const noBody = answer.status === 204 || (answer.status >= 300 && answer.status < 400);
      res.writeHead(answer.status, {
        ...(noBody ? {} : { "content-type": "application/json" }),
        ...answer.headers,
      });
      res.end(noBody ? undefined : JSON.stringify(answer.body ?? {}));
    });
  });

  function control(req: FakeRequest): FakeReply | undefined {
    switch (req.path) {
      case "/__reset":
        provider.reset();
        options.reset?.();
        return reply(200, { ok: true });
      case "/__grants":
        return reply(200, provider.grants());
      case "/__authorizations":
        return reply(200, provider.authorizations());
      case "/__expire":
        provider.expire();
        return reply(200, { ok: true });
      case "/__sign-in-as":
        if (req.method !== "POST") return reply(405, {});
        provider.signInAs(JSON.parse(req.body) as object);
        return reply(200, { ok: true });
      default:
        return undefined;
    }
  }

  server.listen(options.port);
  return server;
}

/** The bearer token of a request, if it has one. */
export function bearerOf(req: FakeRequest): string | undefined {
  return /^Bearer (.+)$/.exec(req.headers.authorization ?? "")?.[1];
}

/** A 302 back to the client's redirect URI with these parameters added. */
export function redirectBack(redirectUri: string, params: Record<string, string>): FakeReply {
  const back = new URL(redirectUri);
  for (const [k, v] of Object.entries(params)) back.searchParams.set(k, v);
  return { status: 302, headers: { location: back.toString() } };
}
