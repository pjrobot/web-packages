/**
 * Check a web app's environment once, at start-up, with one message naming every bad
 * variable.
 *
 * An app builds its schema from fragments: the shared ones here (`database`, `auth`,
 * `migrations`, `e2eFlag`, `together`) and its own zod fields. Each fragment is a set of fields plus any checks that
 * span more than one variable. `defineEnv` joins them:
 *
 * ```ts
 * export const env = defineEnv(({ production }) => [
 *   database({ production, localUrl: "postgres://app:app@localhost:5442/app" }),
 *   auth({ production }),
 *   together("GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET"),
 *   { shape: { APP_TIME_ZONE: z.string().default("Europe/London") } },
 * ]);
 *
 * env.get().DATABASE_URL; // parsed from process.env on first call, then kept
 * ```
 *
 * Rules every app gets:
 *
 * - An empty or all-whitespace value counts as unset: `FOO=` in an env file is a forgotten
 *   value, not a deliberate empty string.
 * - Local defaults apply only outside production (`NODE_ENV=production`, set by the Dockerfile
 *   and by `next start`). The fragment builder is told which it is, so a production default
 *   cannot exist by accident.
 * - Every field and every check runs, and the error lists all of their problems, so one start
 *   shows everything that needs fixing.
 * - Messages name the variable and never include its value.
 */
import { accessSync, constants } from "node:fs";
import { z } from "zod";

/** `process.env`, or a plain object in tests. */
export type Source = Record<string, string | undefined>;

export interface Problem {
  /** The variable at fault. */
  name: string;
  /** What is wrong with it, without its value. */
  message: string;
}

/**
 * A check across variables, run on the cleaned source (empty values already removed). It
 * returns the problems it finds; an empty array means the environment passes.
 */
export type Check = (source: Source, context: { production: boolean }) => Problem[];

export interface Fragment<S extends z.ZodRawShape = z.ZodRawShape> {
  shape?: S;
  checks?: readonly Check[];
}

export interface Env<T> {
  /** Parse `source` (default `process.env`). Throws an `EnvError` listing every problem. */
  parse(source?: Source): T;
  /**
   * Parse `process.env` on first call and keep the result. Lazy, so that `next build`, which
   * imports route modules without a runtime environment, never triggers it.
   */
  get(): T;
}

export class EnvError extends Error {
  override name = "EnvError";
  readonly problems: readonly Problem[];
  constructor(problems: readonly Problem[], mode: "production" | "development") {
    super(
      `Invalid environment (${mode}):\n${problems.map((p) => `  ${p.name}: ${p.message}`).join("\n")}`,
    );
    this.problems = problems;
  }
}

/** Unset and empty are the same thing. */
function clean(source: Source): Source {
  const out: Source = {};
  for (const [key, value] of Object.entries(source)) {
    if (value !== undefined && value.trim() !== "") out[key] = value;
  }
  return out;
}

function problemFrom(issue: z.core.$ZodIssue): Problem {
  const name = issue.path[0] === undefined ? "(environment)" : String(issue.path[0]);
  // zod's message for a missing value is about types; say what the reader needs.
  const message =
    issue.code === "invalid_type" && issue.input === undefined ? "is not set" : issue.message;
  return { name, message };
}

type Shapes<F> = F extends readonly (infer Item)[]
  ? (Item extends Fragment<infer S> ? (x: S) => void : never) extends (x: infer I) => void
    ? I
    : never
  : never;

type Parsed<F> = z.infer<z.ZodObject<Extract<Shapes<F>, z.ZodRawShape>>>;

/** Join fragments into one environment. `build` is called on every parse. */
export function defineEnv<const F extends readonly Fragment[]>(
  build: (context: { production: boolean }) => F,
): Env<Parsed<F>> {
  function parse(source: Source = process.env): Parsed<F> {
    const env = clean(source);
    const production = env.NODE_ENV === "production";
    const fragments = build({ production });

    const shape: z.ZodRawShape = {};
    for (const fragment of fragments) Object.assign(shape, fragment.shape);
    const result = z.object(shape).safeParse(env);

    const problems = [
      ...(result.success ? [] : result.error.issues.map(problemFrom)),
      ...fragments.flatMap((f) => (f.checks ?? []).flatMap((check) => check(env, { production }))),
    ];
    if (problems.length > 0) {
      throw new EnvError(problems, production ? "production" : "development");
    }
    return result.data as Parsed<F>;
  }

  let cached: Parsed<F> | undefined;
  return {
    parse,
    get() {
      cached ??= parse();
      return cached;
    },
  };
}

/** `schema` in production, optional elsewhere. */
export function requiredInProduction<T extends z.ZodType>(production: boolean, schema: T) {
  return production ? schema : schema.optional();
}

function readable(path: string): boolean {
  try {
    accessSync(path, constants.R_OK);
    return true;
  } catch {
    return false;
  }
}

const VERIFYING_SSLMODES = new Set(["verify-ca", "verify-full"]);

/**
 * `DATABASE_URL`, with the CA certificate a verifying `sslmode` needs.
 *
 * postgres.js 4.1+ reads the CA from the URL's `sslrootcert` (or trusts the system CAs for
 * `sslrootcert=system`) and checks the certificate against an IP host itself. So
 * `sslmode=verify-ca` or `verify-full` needs `sslrootcert` in the URL. Without it, the
 * server's certificate would be checked against Node's public CAs and refused.
 *
 * A named certificate must be readable: postgres.js reads it when the client is created,
 * and failing here names the variable instead.
 */
export function database(options: {
  production: boolean;
  /** Used for `DATABASE_URL` outside production when it is unset. */
  localUrl: string;
  /** For tests. */
  fileIsReadable?: (path: string) => boolean;
}) {
  const isReadable = options.fileIsReadable ?? readable;
  const url = z.url({ protocol: /^postgres(ql)?$/, error: "must be a postgres:// URL" });
  const tls: Check = (env) => {
    const problems: Problem[] = [];
    let params: URLSearchParams | null = null;
    try {
      params = new URL(env.DATABASE_URL ?? options.localUrl).searchParams;
    } catch {
      // DATABASE_URL's own field reports a URL that does not parse.
    }
    const sslmode = params?.get("sslmode") ?? null;
    const rootcert = params?.get("sslrootcert") ?? null;
    if (sslmode && VERIFYING_SSLMODES.has(sslmode) && !rootcert) {
      problems.push({
        name: "DATABASE_URL",
        message: `sslmode=${sslmode} needs sslrootcert=<path to the CA certificate>, or "system"`,
      });
    }
    if (rootcert && rootcert !== "system" && !isReadable(rootcert)) {
      problems.push({ name: "DATABASE_URL", message: `cannot read sslrootcert ${rootcert}` });
    }
    return problems;
  };
  return {
    shape: {
      DATABASE_URL: options.production ? url : url.default(options.localUrl),
    },
    checks: [tls],
  } satisfies Fragment;
}

/**
 * better-auth's `BETTER_AUTH_SECRET` (32+ characters), `BETTER_AUTH_URL` and
 * `BETTER_AUTH_TRUSTED_ORIGINS` (comma-separated, parsed to an array). The first two are
 * required in production. Outside production better-auth falls back to its own development
 * secret and infers the base URL from the request, so `next dev` works before an env file
 * exists.
 */
export function auth(options: { production: boolean }) {
  const origin = z.url({ protocol: /^https?$/, error: "must be an http(s) URL" });
  const secret = z.string().min(32, "must be at least 32 characters");
  return {
    shape: {
      BETTER_AUTH_SECRET: requiredInProduction(options.production, secret),
      BETTER_AUTH_URL: requiredInProduction(options.production, origin),
      BETTER_AUTH_TRUSTED_ORIGINS: z
        .string()
        .default("")
        .transform((v) =>
          v
            .split(",")
            .map((o) => o.trim())
            .filter(Boolean),
        )
        .pipe(z.array(origin)),
    },
  } satisfies Fragment;
}

function list(names: readonly string[]): string {
  if (names.length <= 1) return names.join("");
  return `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
}

/**
 * Variables that only work together, such as an OAuth client's id and secret: all set, or
 * none. Half a pair otherwise means a sign-in provider that is silently not offered. Each
 * missing variable is reported by name. The fields themselves are not declared; add them to
 * a shape if the app reads them through the parsed environment.
 */
export function together(...names: [string, string, ...string[]]): Fragment<Record<never, never>> {
  const check: Check = (env) => {
    const set = names.filter((n) => env[n] !== undefined);
    if (set.length === 0 || set.length === names.length) return [];
    const verb = set.length === 1 ? "is" : "are";
    return names
      .filter((n) => env[n] === undefined)
      .map((name) => ({
        name,
        message: `is not set, but ${list(set)} ${verb}: set all of ${list(names)}, or none`,
      }));
  };
  return { checks: [check] };
}

/**
 * `MIGRATIONS_DIR`: where the migrate script finds the SQL migrations, `drizzle` unless set.
 * The production image keeps them beside the bundled scripts; the variable is for running the
 * script from anywhere else.
 */
export function migrations() {
  return { shape: { MIGRATIONS_DIR: z.string().default("drizzle") } };
}

const e2eSwitch = () =>
  z
    .literal("1", { error: 'must be "1" or unset' })
    .optional()
    .transform((v) => v === "1");

/**
 * A switch only the e2e suite's Playwright config sets, such as `LEDGER_E2E`: `"1"` or unset,
 * parsed to a boolean, and anything else an error, so a typo can't half-enable it. The app uses
 * it to turn off what a test run can't live with (better-auth's sign-in rate limit), and
 * nothing else.
 */
export function e2eFlag<const N extends string>(name: N) {
  return { shape: { [name]: e2eSwitch() } as Record<N, ReturnType<typeof e2eSwitch>> };
}

/**
 * For `instrumentation.ts`'s `register()`. Runs `check` (typically `env.get()`, imported
 * inside it), and on failure:
 *
 * - in production, prints the error and exits with status 1, whatever the error. A throw
 *   alone is not enough: Next logs "Failed to prepare server", stays up and answers every
 *   request with a 500, which keeps a broken container running (seen against `next start`,
 *   2026-11-26). An exit is what an orchestrator can act on.
 * - in development, rethrows, for Next's code frame. `next dev` 16.2 then stops serving too;
 *   an env file change needs a restart in any case.
 *
 * ```ts
 * export async function register() {
 *   if (process.env.NEXT_RUNTIME !== "nodejs") return;
 *   const { checkAtStartup } = await import("@peterramsay/server-env");
 *   await checkAtStartup(async () => (await import("./server/env")).env.get());
 * }
 * ```
 */
export async function checkAtStartup(
  check: () => unknown,
  options: { source?: Source; exit?: (code: number) => never } = {},
): Promise<void> {
  const source = options.source ?? process.env;
  try {
    await check();
  } catch (error) {
    if (source.NODE_ENV !== "production") throw error;
    // Before the exit, so it reaches the container's log. A stack trace adds nothing to an
    // EnvError, whose message is the whole diagnosis.
    console.error(error instanceof EnvError ? error.message : error);
    (options.exit ?? process.exit)(1);
  }
}
