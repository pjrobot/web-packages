/**
 * Downloads each provider's official sign-in logo from the provider into the app. The command
 * is `sign-in-buttons-fetch` (cli.ts); this is the part a script or a test can call.
 */
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { SIGN_IN, type SignInProvider } from "./logos.js";

export interface FetchResult {
  provider: SignInProvider;
  path: string;
  /** "written" for a new download, "unchanged" when the right file was already there. */
  state: "written" | "unchanged";
}

const sha256 = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");

/**
 * Fetches every logo into `directory`. Throws, having written nothing for that provider, when
 * a download fails or is not the pinned file. `get` is `fetch`, replaceable for tests.
 */
export async function fetchLogos(
  directory: string,
  get: (url: string) => Promise<Response> = fetch,
): Promise<FetchResult[]> {
  await mkdir(directory, { recursive: true });
  const results: FetchResult[] = [];
  for (const provider of Object.keys(SIGN_IN) as SignInProvider[]) {
    const logo = SIGN_IN[provider];
    const path = join(directory, logo.file);
    const existing = await readFile(path).catch(() => undefined);
    if (existing && sha256(existing) === logo.sha256) {
      results.push({ provider, path, state: "unchanged" });
      continue;
    }
    const response = await get(logo.url);
    if (!response.ok) {
      throw new Error(`${provider}: GET ${logo.url} answered ${response.status}`);
    }
    const bytes = new Uint8Array(await response.arrayBuffer());
    const sum = sha256(bytes);
    if (sum !== logo.sha256) {
      throw new Error(
        `${provider}: ${logo.url} is not the file this package pins ` +
          `(sha256 ${sum}, expected ${logo.sha256}). See ${logo.guidelines}.`,
      );
    }
    await writeFile(path, bytes);
    results.push({ provider, path, state: "written" });
  }
  return results;
}
