import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative, resolve, sep } from "node:path";

import picomatch from "picomatch";

import {
  type AllowEntry,
  BUILT_IN_EXCLUDE,
  type Config,
  DEFAULT_INCLUDE,
  detectOptions,
} from "./config.js";
import type { RuleId } from "./detect.js";
import { ParseError, scanSource } from "./scan.js";

export interface Finding {
  /** Relative to the root, with forward slashes. */
  file: string;
  line: number;
  column: number;
  rule: RuleId | "parse-error";
  value: string;
  message: string;
}

export interface AllowedFinding extends Finding {
  reason: string;
}

export interface LintResult {
  /** Findings that fail the run. */
  findings: Finding[];
  /** Findings an allowlist entry accepted. */
  allowed: AllowedFinding[];
  /** Allowlist entries that matched nothing: the value they allowed has gone. */
  unusedAllows: AllowEntry[];
  filesScanned: number;
}

export interface LintOptions {
  /** The directory globs and allowlist paths are relative to: the config file's directory. */
  root: string;
  config: Config;
  /** Lint only these files (paths relative to `root` or absolute), still filtered by the globs. */
  files?: string[];
}

const MESSAGES: Record<RuleId, (value: string) => string> = {
  "color-hex": (v) => `raw colour ${v}: use a colour token`,
  "color-function": (v) => `raw colour ${v}: use a colour token`,
  "color-named": (v) => `named colour "${v}": use a colour token`,
  "tailwind-color": (v) => `arbitrary colour ${v}: use a token utility such as bg-<token>`,
  "tailwind-spacing": (v) => `arbitrary spacing ${v}: use the spacing scale`,
  "tailwind-font-size": (v) => `arbitrary font size ${v}: use a type-scale utility such as text-xs`,
  "tailwind-radius": (v) => `arbitrary radius ${v}: use a radius utility such as rounded-sm`,
};

const toPosix = (path: string) => path.split(sep).join("/");

/** Every file under `root` that git would track, or, outside a git checkout, every file. */
function listFiles(root: string): string[] {
  try {
    const out = execFileSync(
      "git",
      ["ls-files", "-z", "--cached", "--others", "--exclude-standard", "--deduplicate"],
      {
        cwd: root,
        encoding: "utf8",
        maxBuffer: 256 * 1024 * 1024,
        stdio: ["ignore", "pipe", "ignore"],
      },
    );
    return out.split("\0").filter(Boolean);
  } catch {
    const files: string[] = [];
    const skip = new Set(["node_modules", ".git", ".next", ".turbo", "dist", "build", "coverage"]);
    const walk = (dir: string) => {
      for (const entry of readdirSync(join(root, dir), { withFileTypes: true })) {
        const path = dir ? `${dir}/${entry.name}` : entry.name;
        if (entry.isDirectory()) {
          if (!skip.has(entry.name)) walk(path);
        } else if (entry.isFile()) {
          files.push(path);
        }
      }
    };
    walk("");
    return files;
  }
}

/** Offsets of the start of each line, for turning an offset into line and column. */
function lineStarts(text: string): number[] {
  const starts = [0];
  for (let i = 0; i < text.length; i++) if (text.charCodeAt(i) === 10) starts.push(i + 1);
  return starts;
}

function position(starts: number[], offset: number): { line: number; column: number } {
  let low = 0;
  let high = starts.length - 1;
  while (low < high) {
    const mid = (low + high + 1) >> 1;
    if ((starts[mid] ?? 0) <= offset) low = mid;
    else high = mid - 1;
  }
  return { line: low + 1, column: offset - (starts[low] ?? 0) + 1 };
}

export function lintTokens(options: LintOptions): LintResult {
  const { root, config } = options;
  const glob = { dot: true };
  const included = picomatch(config.include ?? DEFAULT_INCLUDE, glob);
  const excluded = picomatch(
    [...BUILT_IN_EXCLUDE, ...(config.exclude ?? []), ...(config.tokenFiles ?? [])],
    glob,
  );
  const detect = detectOptions(config);
  const allows = (config.allow ?? []).map((entry) => ({
    entry,
    matches: picomatch(entry.file, glob),
    used: false,
  }));

  const candidates = options.files
    ? options.files.map((f) => toPosix(relative(root, resolve(root, f))))
    : listFiles(root);
  const files = candidates.filter((f) => included(f) && !excluded(f)).sort();

  const findings: Finding[] = [];
  const allowed: AllowedFinding[] = [];

  for (const file of files) {
    let text: string;
    try {
      text = readFileSync(join(root, file), "utf8");
    } catch {
      continue; // deleted since git listed it
    }
    let matches: ReturnType<typeof scanSource>;
    try {
      matches = scanSource(text, file, detect);
    } catch (error) {
      if (!(error instanceof ParseError)) throw error;
      const { line, column } = position(lineStarts(text), error.offset);
      findings.push({
        file,
        line,
        column,
        rule: "parse-error",
        value: "",
        message: `could not parse, so not checked: ${error.message}`,
      });
      continue;
    }
    if (matches.length === 0) continue;

    const starts = lineStarts(text);
    for (const m of matches) {
      const finding: Finding = {
        file,
        ...position(starts, m.start),
        rule: m.rule,
        value: m.value,
        message: MESSAGES[m.rule](m.value),
      };
      const allow = allows.find(
        (a) =>
          a.matches(file) &&
          (a.entry.value === undefined || a.entry.value === m.value) &&
          (a.entry.rule === undefined || a.entry.rule === m.rule),
      );
      if (allow) {
        allow.used = true;
        allowed.push({ ...finding, reason: allow.entry.reason });
      } else {
        findings.push(finding);
      }
    }
  }

  // Only a full run can say an entry is unused; a run over a few files sees too little.
  const unusedAllows = options.files ? [] : allows.filter((a) => !a.used).map((a) => a.entry);
  return { findings, allowed, unusedAllows, filesScanned: files.length };
}
