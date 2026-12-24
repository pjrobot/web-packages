import { readFileSync } from "node:fs";

import {
  DEFAULT_SCALE_UTILITIES,
  type DetectOptions,
  RULE_IDS,
  type RuleId,
  SCALE_RULE_IDS,
  type ScaleOptions,
  type ScaleRuleId,
} from "./detect.js";

/** One accepted finding. Every entry says why, so the allowlist reads as a list of decisions. */
export interface AllowEntry {
  /** A path or glob, relative to the config file's directory. */
  file: string;
  /** The exact value as reported, e.g. `#0b0b0c` or `bg-[#fff]`. Omitted: any value. */
  value?: string;
  /** Only this rule. Omitted: any rule. */
  rule?: RuleId;
  /** Why this one is allowed. Required and non-empty. */
  reason: string;
}

/** Options for a size-scale rule: `tailwind-spacing`, `tailwind-font-size`, `tailwind-radius`. */
export interface ScaleRule {
  /** Replaces the rule's default list of utilities. */
  utilities?: string[];
  /** Arbitrary values allowed everywhere, e.g. `["1px"]`. */
  allow?: string[];
}

/** @deprecated Use {@link ScaleRule}, which every size-scale rule takes. */
export type SpacingRule = ScaleRule;

export type RulesConfig = {
  [K in RuleId]?: K extends ScaleRuleId ? boolean | ScaleRule : boolean;
};

export interface Config {
  /** Files to scan, as globs relative to the config file. Default: JS, TS and CSS sources. */
  include?: string[];
  /** Files to skip, added to the built-in exclusions (node_modules, build output). */
  exclude?: string[];
  /** The files that define the tokens. Raw values are what they are for, so they are skipped. */
  tokenFiles?: string[];
  /** Turn a rule off with `false`; the size-scale rules also take `utilities` and `allow`. */
  rules?: RulesConfig;
  allow?: AllowEntry[];
}

export const DEFAULT_INCLUDE = ["**/*.{js,jsx,ts,tsx,mjs,cjs,mts,cts,css}"];

/** Always skipped: dependencies, build output, generated declarations. */
export const BUILT_IN_EXCLUDE = [
  "**/node_modules/**",
  "**/.next/**",
  "**/.turbo/**",
  "**/.expo/**",
  "**/dist/**",
  "**/build/**",
  "**/out/**",
  "**/coverage/**",
  "**/*.d.ts",
  "**/*.min.js",
  "**/*.min.css",
];

export const DEFAULT_CONFIG_FILE = "lint-tokens.config.json";

export class ConfigError extends Error {}

function strings(value: unknown, where: string): string[] | undefined {
  if (value === undefined) return undefined;
  if (!Array.isArray(value) || value.some((v) => typeof v !== "string")) {
    throw new ConfigError(`${where} must be a list of strings.`);
  }
  return value as string[];
}

/** Checks a parsed config and returns it typed. Unknown keys are errors, so typos are caught. */
export function validateConfig(raw: unknown, source = "config"): Config {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    throw new ConfigError(`${source}: must be a JSON object.`);
  }
  const known = new Set(["$schema", "include", "exclude", "tokenFiles", "rules", "allow"]);
  for (const key of Object.keys(raw)) {
    if (!known.has(key)) throw new ConfigError(`${source}: unknown key "${key}".`);
  }
  const r = raw as Record<string, unknown>;
  const config: Config = {};

  const include = strings(r.include, `${source}: include`);
  const exclude = strings(r.exclude, `${source}: exclude`);
  const tokenFiles = strings(r.tokenFiles, `${source}: tokenFiles`);
  if (include) config.include = include;
  if (exclude) config.exclude = exclude;
  if (tokenFiles) config.tokenFiles = tokenFiles;

  if (r.rules !== undefined) {
    if (typeof r.rules !== "object" || r.rules === null || Array.isArray(r.rules)) {
      throw new ConfigError(`${source}: rules must be an object.`);
    }
    const rules: RulesConfig = {};
    for (const [name, value] of Object.entries(r.rules)) {
      if (!RULE_IDS.includes(name as RuleId)) {
        throw new ConfigError(
          `${source}: unknown rule "${name}". Rules are ${RULE_IDS.join(", ")}.`,
        );
      }
      if (
        SCALE_RULE_IDS.includes(name as ScaleRuleId) &&
        typeof value === "object" &&
        value !== null
      ) {
        const v = value as Record<string, unknown>;
        for (const key of Object.keys(v)) {
          if (key !== "utilities" && key !== "allow") {
            throw new ConfigError(`${source}: rules.${name}: unknown key "${key}".`);
          }
        }
        const scale: ScaleRule = {};
        const utilities = strings(v.utilities, `${source}: rules.${name}.utilities`);
        const allow = strings(v.allow, `${source}: rules.${name}.allow`);
        if (utilities) scale.utilities = utilities;
        if (allow) scale.allow = allow;
        rules[name as ScaleRuleId] = scale;
      } else if (typeof value === "boolean") {
        rules[name as RuleId] = value;
      } else {
        throw new ConfigError(`${source}: rules.${name} must be true or false.`);
      }
    }
    config.rules = rules;
  }

  if (r.allow !== undefined) {
    if (!Array.isArray(r.allow)) throw new ConfigError(`${source}: allow must be a list.`);
    config.allow = r.allow.map((entry, i) => {
      const where = `${source}: allow[${i}]`;
      if (typeof entry !== "object" || entry === null) {
        throw new ConfigError(`${where} must be an object.`);
      }
      const e = entry as Record<string, unknown>;
      for (const key of Object.keys(e)) {
        if (!["file", "value", "rule", "reason"].includes(key)) {
          throw new ConfigError(`${where}: unknown key "${key}".`);
        }
      }
      if (typeof e.file !== "string" || e.file === "") {
        throw new ConfigError(`${where}: file is required.`);
      }
      if (typeof e.reason !== "string" || e.reason.trim() === "") {
        throw new ConfigError(`${where} (${e.file}): reason is required. Say why it is allowed.`);
      }
      if (e.value !== undefined && typeof e.value !== "string") {
        throw new ConfigError(`${where}: value must be a string.`);
      }
      if (e.rule !== undefined && !RULE_IDS.includes(e.rule as RuleId)) {
        throw new ConfigError(`${where}: unknown rule "${String(e.rule)}".`);
      }
      const allowed: AllowEntry = { file: e.file, reason: e.reason };
      if (e.value !== undefined) allowed.value = e.value as string;
      if (e.rule !== undefined) allowed.rule = e.rule as RuleId;
      return allowed;
    });
  }

  return config;
}

export function loadConfig(path: string): Config {
  let text: string;
  try {
    text = readFileSync(path, "utf8");
  } catch (error) {
    throw new ConfigError(`Cannot read ${path}: ${(error as Error).message}`);
  }
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch (error) {
    throw new ConfigError(`${path} is not valid JSON: ${(error as Error).message}`);
  }
  return validateConfig(raw, path);
}

/** The rule set and size-scale options a config amounts to. */
export function detectOptions(config: Config): DetectOptions {
  const rules = new Set<RuleId>(RULE_IDS);
  for (const [name, value] of Object.entries(config.rules ?? {})) {
    if (value === false) rules.delete(name as RuleId);
  }
  const scale = (rule: ScaleRuleId): ScaleOptions => {
    const value = config.rules?.[rule];
    const options: ScaleRule = typeof value === "object" ? value : {};
    return {
      utilities: new Set(options.utilities ?? DEFAULT_SCALE_UTILITIES[rule]),
      allow: new Set(options.allow ?? []),
    };
  };
  return {
    rules,
    scales: {
      "tailwind-spacing": scale("tailwind-spacing"),
      "tailwind-font-size": scale("tailwind-font-size"),
      "tailwind-radius": scale("tailwind-radius"),
    },
  };
}
