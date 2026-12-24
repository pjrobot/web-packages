#!/usr/bin/env node
/**
 * Downloads each provider's official sign-in logo from the provider into the app:
 *
 *   sign-in-buttons-fetch [directory]     # default: public/sign-in
 *
 * Run once and commit the files; run again to check them. Each file is compared with the
 * checksum this package pins, and one that differs is not written: the provider has changed
 * its logo or moved it, and someone should look before an app shows it.
 */
import { fetchLogos } from "./fetch.js";

const directory = process.argv[2] ?? "public/sign-in";
try {
  for (const { path, state } of await fetchLogos(directory)) {
    console.log(`${path}: ${state}`);
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
}
