#!/usr/bin/env node
import { existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { parseArgs } from "node:util";

import { ConfigError, DEFAULT_CONFIG_FILE, loadConfig } from "./config.js";
import { formatJson, formatText } from "./format.js";
import { lintTokens } from "./lint.js";

const USAGE = `Usage: lint-tokens [--config <file>] [--format text|json] [--list-allowed] [files...]

Fails on raw colours and arbitrary Tailwind colour, spacing, font-size and radius values outside
the token files.
Reads ${DEFAULT_CONFIG_FILE} from the current directory unless --config names another; with no
config file, it scans every JS, TS and CSS source with the defaults. Given files, it checks only
those (still filtered by the config's globs).

Exit status: 0 clean, 1 findings, 2 a usage or config error.`;

function main(argv: string[]): number {
  let parsed: ReturnType<typeof parse>;
  try {
    parsed = parse(argv);
  } catch (error) {
    process.stderr.write(`${(error as Error).message}\n\n${USAGE}\n`);
    return 2;
  }
  const { values, positionals } = parsed;
  if (values.help) {
    process.stdout.write(`${USAGE}\n`);
    return 0;
  }
  if (values.format !== "text" && values.format !== "json") {
    process.stderr.write(`--format must be text or json\n`);
    return 2;
  }

  const configPath = resolve(values.config ?? DEFAULT_CONFIG_FILE);
  let config = {};
  try {
    if (values.config !== undefined || existsSync(configPath)) config = loadConfig(configPath);
  } catch (error) {
    if (error instanceof ConfigError) {
      process.stderr.write(`lint-tokens: ${error.message}\n`);
      return 2;
    }
    throw error;
  }

  const root =
    values.config !== undefined || existsSync(configPath) ? dirname(configPath) : process.cwd();
  const result = lintTokens({
    root,
    config,
    ...(positionals.length > 0 ? { files: positionals.map((f) => resolve(f)) } : {}),
  });

  if (values.format === "json") {
    process.stdout.write(formatJson(result));
  } else {
    if (values["list-allowed"]) {
      for (const a of result.allowed) {
        process.stdout.write(`${a.file}:${a.line}:${a.column}  allowed  ${a.value}: ${a.reason}\n`);
      }
    }
    const out =
      result.findings.length + result.unusedAllows.length > 0 ? process.stderr : process.stdout;
    out.write(formatText(result));
  }
  return result.findings.length + result.unusedAllows.length > 0 ? 1 : 0;
}

function parse(argv: string[]) {
  return parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      config: { type: "string", short: "c" },
      format: { type: "string", default: "text" },
      "list-allowed": { type: "boolean", default: false },
      help: { type: "boolean", short: "h", default: false },
    },
  });
}

process.exitCode = main(process.argv.slice(2));
