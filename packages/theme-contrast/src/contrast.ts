/**
 * WCAG 2.2 contrast: the ratio between two colours, and checking a theme's token pairs against
 * the minimums.
 */

function channelToLinear(channel: number): number {
  const c = channel / 255;
  return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

const HEX = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i;

/** True for a #rgb or #rrggbb colour, the only values the maths reads. */
export function isHex(value: string): boolean {
  return HEX.test(value.trim());
}

/** Relative luminance of a #rgb or #rrggbb colour. */
export function relativeLuminance(hex: string): number {
  if (!isHex(hex)) throw new Error(`not a #rgb or #rrggbb colour: ${hex}`);
  let h = hex.trim().slice(1);
  if (h.length === 3) h = [...h].map((ch) => ch + ch).join("");
  const r = Number.parseInt(h.slice(0, 2), 16);
  const g = Number.parseInt(h.slice(2, 4), 16);
  const b = Number.parseInt(h.slice(4, 6), 16);
  return 0.2126 * channelToLinear(r) + 0.7152 * channelToLinear(g) + 0.0722 * channelToLinear(b);
}

/** WCAG 2.2 contrast ratio between two sRGB hex colours, from 1 to 21. */
export function contrastRatio(a: string, b: string): number {
  const la = relativeLuminance(a);
  const lb = relativeLuminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

export interface ContrastPair {
  /** Token names, without the leading `--`. */
  foreground: string;
  background: string;
  /** 4.5 for text (1.4.3, AA), 3 for anything else that must be seen (1.4.11). */
  minimum: 4.5 | 3;
  /** Where the pairing is used, for the failure message. */
  note: string;
}

/** A pair read as text: 4.5:1. */
export const text = (foreground: string, background: string, note: string): ContrastPair => ({
  foreground,
  background,
  minimum: 4.5,
  note,
});

/** A pair that must be seen but isn't text (a focus ring, a filled control): 3:1. */
export const nonText = (foreground: string, background: string, note: string): ContrastPair => ({
  foreground,
  background,
  minimum: 3,
  note,
});

export interface ContrastFailure {
  theme: string;
  pair: ContrastPair;
  /** 0 when a value isn't a hex colour. */
  ratio: number;
  foregroundValue: string;
  backgroundValue: string;
}

export interface CheckOptions {
  /**
   * What to do with a pair whose token is missing or isn't a hex colour (`color-mix()`, a
   * keyword). "fail", the default, reports it, so nothing passes unchecked; "skip" leaves it
   * out, for a stylesheet that mixes colours the maths can't read.
   */
  unresolved?: "fail" | "skip";
}

/** The pairs a theme fails. */
export function checkContrast(
  theme: string,
  tokens: ReadonlyMap<string, string>,
  pairs: readonly ContrastPair[],
  options: CheckOptions = {},
): ContrastFailure[] {
  const failures: ContrastFailure[] = [];
  for (const pair of pairs) {
    const foregroundValue = tokens.get(pair.foreground) ?? "(undefined)";
    const backgroundValue = tokens.get(pair.background) ?? "(undefined)";
    const readable = isHex(foregroundValue) && isHex(backgroundValue);
    if (!readable && options.unresolved === "skip") continue;
    const ratio = readable ? contrastRatio(foregroundValue, backgroundValue) : 0;
    if (ratio < pair.minimum) {
      failures.push({ theme, pair, ratio, foregroundValue, backgroundValue });
    }
  }
  return failures;
}

/** One line per failure, for a test's assertion message. */
export function formatFailures(failures: readonly ContrastFailure[]): string {
  return failures
    .map(
      (f) =>
        `  [${f.theme}] --${f.pair.foreground} (${f.foregroundValue}) on --${f.pair.background} ` +
        `(${f.backgroundValue}): ${f.ratio.toFixed(2)}:1, needs ${f.pair.minimum}:1 (${f.pair.note})`,
    )
    .join("\n");
}
