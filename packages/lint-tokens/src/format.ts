import type { LintResult } from "./lint.js";

/** `file:line:column  rule  message`, one per line, then a summary. Paths are clickable. */
export function formatText(result: LintResult): string {
  const lines: string[] = [];
  for (const f of result.findings) {
    lines.push(`${f.file}:${f.line}:${f.column}  ${f.rule}  ${f.message}`);
  }
  for (const entry of result.unusedAllows) {
    const what = [entry.rule, entry.value].filter(Boolean).join(" ") || "anything";
    lines.push(
      `lint-tokens.config.json  unused-allow  ${entry.file} allows ${what}, which is no longer there: remove the entry`,
    );
  }
  const problems = result.findings.length + result.unusedAllows.length;
  const summary =
    problems === 0
      ? `lint-tokens: ${result.filesScanned} files, no raw design values` +
        (result.allowed.length ? ` (${result.allowed.length} allowed by the config)` : "")
      : `lint-tokens: ${result.findings.length} raw design value${result.findings.length === 1 ? "" : "s"}` +
        (result.unusedAllows.length ? `, ${result.unusedAllows.length} unused allow entries` : "") +
        ` in ${result.filesScanned} files` +
        (result.allowed.length ? ` (${result.allowed.length} more allowed by the config)` : "");
  lines.push(summary);
  return `${lines.join("\n")}\n`;
}

export function formatJson(result: LintResult): string {
  return `${JSON.stringify(result, null, 2)}\n`;
}
