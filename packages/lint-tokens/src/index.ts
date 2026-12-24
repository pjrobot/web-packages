/**
 * Lint for raw design values: colours written as literals, and Tailwind arbitrary colour and
 * spacing values, anywhere outside the files that define the tokens.
 *
 * A rule that every colour is a token holds only while something enforces it. This is the
 * lint that does.
 */
export {
  type AllowEntry,
  BUILT_IN_EXCLUDE,
  type Config,
  ConfigError,
  DEFAULT_CONFIG_FILE,
  DEFAULT_INCLUDE,
  detectOptions,
  loadConfig,
  type RulesConfig,
  type ScaleRule,
  type SpacingRule,
  validateConfig,
} from "./config.js";
export {
  DEFAULT_FONT_SIZE_UTILITIES,
  DEFAULT_RADIUS_UTILITIES,
  DEFAULT_SCALE_UTILITIES,
  DEFAULT_SPACING_UTILITIES,
  type DetectOptions,
  detect,
  isColorProperty,
  type Match,
  NAMED_COLORS,
  RULE_IDS,
  type RuleId,
  SCALE_RULE_IDS,
  type ScaleOptions,
  type ScaleRuleId,
} from "./detect.js";
export { formatJson, formatText } from "./format.js";
export {
  type AllowedFinding,
  type Finding,
  type LintOptions,
  type LintResult,
  lintTokens,
} from "./lint.js";
export { languageOf, ParseError, scanCss, scanScript, scanSource } from "./scan.js";
