import { createHash } from "node:crypto";
import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { fetchLogos } from "../src/fetch.js";
import { SIGN_IN } from "../src/logos.js";

const sha256 = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");

// Stand-ins for the providers' files: the pinned checksums are swapped for these bytes' own,
// so the tests need neither the network nor the logos.
const FILES = {
  google: new TextEncoder().encode("a stand-in for Google's file"),
  microsoft: new TextEncoder().encode("a stand-in for Microsoft's file"),
};
const pinned = { google: SIGN_IN.google.sha256, microsoft: SIGN_IN.microsoft.sha256 };

let directory: string;
let requested: string[];

const serve =
  (files: Record<string, Uint8Array | number>) =>
  async (url: string): Promise<Response> => {
    requested.push(url);
    const body = files[url];
    if (typeof body === "number" || body === undefined) {
      return new Response(null, { status: body ?? 404 });
    }
    return new Response(body);
  };

const both = () =>
  serve({ [SIGN_IN.google.url]: FILES.google, [SIGN_IN.microsoft.url]: FILES.microsoft });

beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), "sign-in-fetch-"));
  requested = [];
  SIGN_IN.google.sha256 = sha256(FILES.google);
  SIGN_IN.microsoft.sha256 = sha256(FILES.microsoft);
});

afterEach(() => {
  SIGN_IN.google.sha256 = pinned.google;
  SIGN_IN.microsoft.sha256 = pinned.microsoft;
});

describe("fetchLogos", () => {
  it("writes each provider's file under its own name, from the provider's address", async () => {
    const results = await fetchLogos(join(directory, "nested/dir"), both());
    expect(results.map((r) => r.state)).toEqual(["written", "written"]);
    expect(requested).toEqual([SIGN_IN.google.url, SIGN_IN.microsoft.url]);
    expect(readFileSync(join(directory, "nested/dir/google-g-logo.png"))).toEqual(
      Buffer.from(FILES.google),
    );
    expect(readFileSync(join(directory, "nested/dir/microsoft-symbol.svg"))).toEqual(
      Buffer.from(FILES.microsoft),
    );
  });

  it("downloads nothing when the right files are already there", async () => {
    await fetchLogos(directory, both());
    requested = [];
    const results = await fetchLogos(directory, serve({}));
    expect(results.map((r) => r.state)).toEqual(["unchanged", "unchanged"]);
    expect(requested).toEqual([]);
  });

  it("replaces a file that is not the pinned one", async () => {
    writeFileSync(join(directory, SIGN_IN.google.file), "edited");
    const results = await fetchLogos(directory, both());
    expect(results[0]?.state).toBe("written");
    expect(readFileSync(join(directory, SIGN_IN.google.file))).toEqual(Buffer.from(FILES.google));
  });

  it("refuses a download that is not the pinned file, and writes nothing for it", async () => {
    const get = serve({ [SIGN_IN.google.url]: new TextEncoder().encode("something else") });
    await expect(fetchLogos(directory, get)).rejects.toThrow(/google: .* is not the file/);
    expect(readdirSync(directory)).toEqual([]);
  });

  it("says which provider failed and with what status", async () => {
    const get = serve({ [SIGN_IN.google.url]: FILES.google, [SIGN_IN.microsoft.url]: 404 });
    await expect(fetchLogos(directory, get)).rejects.toThrow(/microsoft: GET .* answered 404/);
  });
});

describe("the pinned logos", () => {
  it("are fetched over https from the providers' own hosts", () => {
    expect(new URL(SIGN_IN.google.url).host).toBe("developers.google.com");
    expect(new URL(SIGN_IN.microsoft.url).host).toBe("learn.microsoft.com");
    for (const logo of Object.values(SIGN_IN)) {
      expect(logo.url).toMatch(/^https:/);
      expect(logo.sha256).toMatch(/^[0-9a-f]{64}$/);
    }
  });
});
