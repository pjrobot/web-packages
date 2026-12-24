#!/usr/bin/env node
/**
 * Publish every package whose version is not in the registry yet.
 *
 * A release is a version bump merged to main: CI runs this on every push to main, and a package
 * whose `version` is already published is skipped. Nothing is ever republished or overwritten,
 * so running it twice is harmless, and a merge that bumps nothing publishes nothing.
 *
 *   node scripts/publish.mjs --dry-run   # what would be published (CI runs this on every PR)
 *   node scripts/publish.mjs             # publish; needs NODE_AUTH_TOKEN, or trusted publishing
 *
 * The registry is npmjs.com, unless NPM_REGISTRY names another. Nothing in the packages is
 * specific to a registry, so publishing to a second one is a second run with its address and
 * token.
 */
import { spawnSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const REGISTRY = (process.env.NPM_REGISTRY || "https://registry.npmjs.org/").replace(/\/?$/, "/");
const dryRun = process.argv.includes("--dry-run");
const root = new URL("..", import.meta.url).pathname;

/** The published versions of `name`, or an empty set if the registry has never heard of it. */
async function publishedVersions(name) {
  const url = `${REGISTRY}${name.replace("/", "%2f")}`;
  const response = await fetch(url, { headers: { accept: "application/json" } });
  if (response.status === 404) return new Set();
  if (!response.ok) {
    // Not "unpublished": a registry that is down must not read as a list of things to publish.
    throw new Error(`GET ${url}: ${response.status} ${response.statusText}`);
  }
  const body = await response.json();
  return new Set(Object.keys(body.versions ?? {}));
}

const packages = readdirSync(join(root, "packages"), { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .map((entry) => {
    const dir = join(root, "packages", entry.name);
    const manifest = JSON.parse(readFileSync(join(dir, "package.json"), "utf8"));
    return { dir, name: manifest.name, version: manifest.version, private: manifest.private };
  })
  .filter((p) => !p.private)
  .sort((a, b) => a.name.localeCompare(b.name));

const pending = [];
for (const p of packages) {
  const versions = await publishedVersions(p.name);
  const state = versions.has(p.version) ? "published" : "to publish";
  console.log(`${p.name}@${p.version}: ${state}`);
  if (!versions.has(p.version)) pending.push(p);
}

if (pending.length === 0) {
  console.log("Nothing to publish.");
  process.exit(0);
}
if (dryRun) {
  console.log(`Would publish ${pending.length}: ${pending.map((p) => p.name).join(", ")}`);
  process.exit(0);
}

// Two ways to authenticate. A token in NODE_AUTH_TOKEN, written to a file outside the checkout
// so it never lands in the repo's own .npmrc and is offered only to the registry being
// published to. Or none: in a GitHub Actions job that may ask for an identity token, npm's
// trusted publishing authenticates the job itself.
const token = process.env.NODE_AUTH_TOKEN;
const trusted = !token && Boolean(process.env.ACTIONS_ID_TOKEN_REQUEST_URL);
if (!token && !trusted) {
  console.error("NODE_AUTH_TOKEN is not set; it must hold a token that may publish.");
  process.exit(1);
}
const env = { ...process.env };
if (token) {
  const { host, pathname } = new URL(REGISTRY);
  const userconfig = join(mkdtempSync(join(tmpdir(), "publish-")), "npmrc");
  writeFileSync(userconfig, `//${host}${pathname}:_authToken=\${NODE_AUTH_TOKEN}\n`, {
    mode: 0o600,
  });
  env.npm_config_userconfig = userconfig;
  env.NPM_CONFIG_USERCONFIG = userconfig;
} else {
  // An empty NODE_AUTH_TOKEN would be offered as a token and refused.
  delete env.NODE_AUTH_TOKEN;
  console.log("No token: publishing as this workflow (trusted publishing).");
}

let failed = 0;
const accepted = [];
for (const p of pending) {
  console.log(`\nPublishing ${p.name}@${p.version}`);
  const result = spawnSync(
    "pnpm",
    ["publish", "--registry", REGISTRY, "--access", "public", "--no-git-checks"],
    {
      cwd: p.dir,
      stdio: "inherit",
      env,
    },
  );
  if (result.status !== 0) {
    console.error(`${p.name}@${p.version} failed to publish.`);
    failed++;
    continue;
  }
  accepted.push(p);
}

// The registry can take minutes to list a version it has just accepted: npmjs.com took about
// four for packages it had never seen (2026-12-24). Keep asking until every accepted version
// is listed, and only call it a failure if one still isn't when the time is up.
const waitSeconds = Number(process.env.PUBLISH_VERIFY_SECONDS ?? 420);
const deadline = Date.now() + waitSeconds * 1000;
let unlisted = accepted;
while (unlisted.length > 0) {
  const still = [];
  for (const p of unlisted) {
    if (!(await publishedVersions(p.name)).has(p.version)) still.push(p);
  }
  unlisted = still;
  if (unlisted.length === 0 || Date.now() >= deadline) break;
  console.log(`Waiting for the registry to list ${unlisted.length} of ${accepted.length}...`);
  await new Promise((resolve) => setTimeout(resolve, 15_000));
}
for (const p of unlisted) {
  console.error(
    `${p.name}@${p.version} was accepted, but the registry did not list it within ${waitSeconds} s.`,
  );
  failed++;
}

process.exit(failed === 0 ? 0 : 1);
