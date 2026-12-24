/**
 * Keeps an end-to-end suite on its own disposable database.
 *
 * An e2e suite does not only read: it creates accounts, seeds rows, and its global setup empties
 * every table before a run. Pointed at the wrong database by a `DATABASE_URL` left in a shell
 * from a development session, it does all of that to real data. The guard here runs before a
 * connection is opened, and refuses any database that does not match the policy it is given.
 *
 * The policy is a parameter, so that one app's rule (port 5433 on a local host) and another's
 * (the database name contains "test") are both expressible.
 *
 * Nothing here depends on Playwright or on a Postgres client. Call it from `globalSetup`, from
 * the Playwright config, and from any support module a worker imports without having run the
 * global setup.
 */

/** What makes a database the disposable one. Every condition given must hold. */
export interface TestDatabasePolicy {
  /** Ports the test database may listen on, e.g. `["5433"]`. An omitted port counts as 5432. */
  ports?: readonly string[];
  /** Hosts it may be on, e.g. `["localhost", "127.0.0.1", "db-test"]`. */
  hosts?: readonly string[];
  /** A pattern its name must match, e.g. `/test/`. */
  databaseName?: RegExp;
  /** Appended to the refusal: how to point the suite at the right database. */
  hint?: string;
}

const DEFAULT_PORT = "5432";

/** Why `url` is not the test database under `policy`, or undefined if it is. */
export function testDatabaseProblem(url: string, policy: TestDatabasePolicy): string | undefined {
  if (!policy.ports && !policy.hosts && !policy.databaseName) {
    // A policy with no conditions would accept every database, which is the one outcome this
    // module exists to prevent.
    throw new Error("A test-database policy needs at least one of ports, hosts or databaseName.");
  }

  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return "the URL could not be parsed";
  }

  const port = parsed.port || DEFAULT_PORT;
  const name = decodeURIComponent(parsed.pathname.replace(/^\//, ""));

  if (policy.ports && !policy.ports.includes(port)) {
    return `port ${port} is not ${list(policy.ports)}`;
  }
  if (policy.hosts && !policy.hosts.includes(parsed.hostname)) {
    return `host ${parsed.hostname} is not ${list(policy.hosts)}`;
  }
  if (policy.databaseName && !policy.databaseName.test(name)) {
    return `the database name "${name}" does not match ${policy.databaseName}`;
  }
  return undefined;
}

/**
 * Throws unless `url` is the test database under `policy`. The message names the host, port and
 * database it refused, never the credentials in the URL.
 */
export function assertTestDatabase(url: string, policy: TestDatabasePolicy): void {
  const problem = testDatabaseProblem(url, policy);
  if (problem === undefined) return;

  let where = "that database";
  try {
    const { hostname, port, pathname } = new URL(url);
    where = `${hostname}:${port || DEFAULT_PORT}${pathname}`;
  } catch {
    // Unparseable: say so without repeating it, since it may hold a password.
  }

  throw new Error(
    `Refusing to run the e2e suite against ${where}: it empties the database it is given, and ${problem}.` +
      (policy.hint ? ` ${policy.hint}` : ""),
  );
}

/**
 * The suite's database URL: the `variable` environment variable if it is set, otherwise
 * `fallback`, which should be the test database itself. Pass the result through
 * {@link assertTestDatabase}, since a variable left over from a dev session lands here too.
 */
export function testDatabaseUrl(
  fallback: string,
  options: { variable?: string; env?: Readonly<Record<string, string | undefined>> } = {},
): string {
  const env = options.env ?? process.env;
  return env[options.variable ?? "DATABASE_URL"] ?? fallback;
}

/** Runs one SQL statement and returns its rows, e.g. postgres.js `sql.unsafe`. */
export type Query = (statement: string) => Promise<readonly unknown[]>;

export interface EmptyDatabaseOptions {
  /** The schema to empty. Default `public`. */
  schema?: string;
  /**
   * Tables to leave alone. Default `["spatial_ref_sys"]`, PostGIS's own table, which holds
   * reference data no migration recreates.
   */
  keep?: readonly string[];
}

/**
 * Truncates every table in the schema except `keep`, restarting identities and cascading. Call
 * it only after {@link assertTestDatabase}. Returns the tables it emptied.
 *
 * With drizzle: `emptyDatabase((s) => db.execute(sql.raw(s)))`; with postgres.js:
 * `emptyDatabase((s) => client.unsafe(s))`.
 */
export async function emptyDatabase(
  query: Query,
  options: EmptyDatabaseOptions = {},
): Promise<string[]> {
  const schema = options.schema ?? "public";
  const keep = new Set(options.keep ?? ["spatial_ref_sys"]);

  const rows = (await query(
    `select tablename from pg_tables where schemaname = ${literal(schema)}`,
  )) as readonly { tablename: string }[];
  const tables = rows.map((row) => row.tablename).filter((name) => !keep.has(name));
  if (tables.length > 0) {
    const names = tables.map((name) => `${identifier(schema)}.${identifier(name)}`);
    await query(`truncate ${names.join(", ")} restart identity cascade`);
  }
  return tables;
}

/** An open connection: run statements on it, then close it. */
export interface Connection {
  query: Query;
  close: () => Promise<void>;
}

export interface PrepareOptions {
  /** The suite's database URL, from {@link testDatabaseUrl}. */
  url: string;
  /** What makes it the test database; checked before anything connects. */
  policy: TestDatabasePolicy;
  /** Open a connection to a URL. With postgres.js: `(u) => { const c = postgres(u, { max: 1 }); return { query: (s) => c.unsafe(s), close: () => c.end() }; }`. */
  connect: (url: string) => Connection | Promise<Connection>;
  /** Apply the app's migrations to the test database, e.g. with drizzle's migrator. */
  migrate: (url: string) => Promise<void>;
  /** The database on the same server to connect to while creating the test one. Default `postgres`. */
  maintenanceDatabase?: string;
  /** Passed to {@link emptyDatabase}. */
  empty?: EmptyDatabaseOptions;
}

/**
 * A global setup's whole job before it seeds: refuse any database but the test one, create it if
 * the server doesn't have it yet (CI's service container makes it; a local server may not),
 * migrate it, and empty every table. Returns the tables it emptied.
 *
 * The guard runs before any connection, and every connection opened here is closed, even when a
 * step fails.
 */
export async function prepareTestDatabase(options: PrepareOptions): Promise<string[]> {
  assertTestDatabase(options.url, options.policy);
  const name = decodeURIComponent(new URL(options.url).pathname.replace(/^\//, ""));

  const maintenance = new URL(options.url);
  maintenance.pathname = `/${options.maintenanceDatabase ?? "postgres"}`;
  await withConnection(options.connect, maintenance.toString(), async (query) => {
    const rows = await query(`select 1 from pg_database where datname = ${literal(name)}`);
    if (rows.length === 0) await query(`create database ${identifier(name)}`);
  });

  await options.migrate(options.url);

  return withConnection(options.connect, options.url, (query) =>
    emptyDatabase(query, options.empty),
  );
}

async function withConnection<T>(
  connect: PrepareOptions["connect"],
  url: string,
  use: (query: Query) => Promise<T>,
): Promise<T> {
  const connection = await connect(url);
  try {
    return await use(connection.query);
  } finally {
    await connection.close();
  }
}

function list(values: readonly string[]): string {
  return values.length === 1 ? `${values[0]}` : `one of ${values.join(", ")}`;
}

function identifier(name: string): string {
  return `"${name.replaceAll('"', '""')}"`;
}

function literal(value: string): string {
  return `'${value.replaceAll("'", "''")}'`;
}
