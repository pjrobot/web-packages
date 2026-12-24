/**
 * Which text in a source file is a value. In CSS that is every declaration's value and every
 * `@apply` list, with comments and `url()`s left out. In JavaScript and TypeScript it is the
 * contents of string and template literals, parsed with Babel so that comments, regular
 * expressions, JSX text, type annotations and import specifiers never count: `#235` in a comment
 * is an issue number, not a colour.
 */
import { parse } from "@babel/parser";

import { type DetectOptions, declarations, detect, isColorProperty, type Match } from "./detect.js";

export type Language = "css" | "js" | "jsx" | "ts" | "tsx";

export function languageOf(file: string): Language | undefined {
  const ext = /\.([cm]?[jt]sx?|css)$/.exec(file)?.[1];
  if (ext === undefined) return undefined;
  if (ext === "css") return "css";
  if (ext.endsWith("tsx")) return "tsx";
  if (ext.endsWith("jsx")) return "jsx";
  return ext.includes("t") ? "ts" : "js";
}

/** Replaces `start..end` of `text` with spaces, keeping newlines, so offsets stay put. */
function blank(text: string, start: number, end: number): string {
  return text.slice(0, start) + text.slice(start, end).replace(/[^\n]/g, " ") + text.slice(end);
}

export function scanCss(text: string, options: DetectOptions): Match[] {
  let clean = text;
  for (const m of text.matchAll(/\/\*[\s\S]*?(?:\*\/|$)/g)) {
    clean = blank(clean, m.index, m.index + m[0].length);
  }
  // Quoted strings (font names, `content`) and url() targets (`url(#gradient)`) are not colours.
  for (const m of clean.matchAll(/"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'|url\([^)]*\)/g)) {
    clean = blank(clean, m.index, m.index + m[0].length);
  }

  const found: Match[] = [];
  for (const d of declarations(clean)) {
    if (d.property === "@apply") continue;
    for (const m of detect(d.value, isColorProperty(d.property), options)) {
      found.push({ ...m, start: m.start + d.start, end: m.end + d.start });
    }
  }
  for (const m of clean.matchAll(/@apply\s+([^;{}]*)/g)) {
    const offset = m.index + m[0].length - (m[1] ?? "").length;
    for (const t of detect(m[1] ?? "", false, options)) {
      found.push({ ...t, start: t.start + offset, end: t.end + offset });
    }
  }
  return dedupe(found);
}

/** Node types whose contents are types, module specifiers or prose, never runtime values. */
const SKIP = new Set([
  "ImportDeclaration",
  "ExportAllDeclaration",
  "ImportExpression",
  "TSTypeAnnotation",
  "TSTypeAliasDeclaration",
  "TSInterfaceDeclaration",
  "TSTypeParameterInstantiation",
  "TSTypeParameterDeclaration",
  "TSModuleDeclaration",
  "TSDeclareFunction",
  "TSImportType",
  "TSExternalModuleReference",
  "Directive",
  "JSXText",
]);

interface Node {
  type: string;
  start?: number | null;
  end?: number | null;
  [key: string]: unknown;
}

function isNode(value: unknown): value is Node {
  return typeof value === "object" && value !== null && typeof (value as Node).type === "string";
}

/** The name of an object key or JSX attribute, if it is a plain one. */
function keyName(node: unknown): string | undefined {
  if (!isNode(node)) return undefined;
  if (node.type === "Identifier" || node.type === "JSXIdentifier") return node.name as string;
  if (node.type === "StringLiteral") return node.value as string;
  return undefined;
}

export class ParseError extends Error {
  constructor(
    message: string,
    readonly offset: number,
  ) {
    super(message);
  }
}

export function scanScript(text: string, language: Language, options: DetectOptions): Match[] {
  const typescript = language === "ts" || language === "tsx";
  const jsx = language !== "ts";
  let ast: Node;
  try {
    ast = parse(text, {
      sourceType: "unambiguous",
      errorRecovery: true,
      allowReturnOutsideFunction: true,
      plugins: [
        ...(typescript ? (["typescript"] as const) : []),
        ...(jsx ? (["jsx"] as const) : []),
      ],
    }) as unknown as Node;
  } catch (error) {
    const e = error as { message?: string; pos?: number };
    throw new ParseError(e.message ?? String(error), e.pos ?? 0);
  }

  const found: Match[] = [];
  const scanText = (start: number, end: number, named: boolean) => {
    const value = text.slice(start, end);
    for (const m of detect(value, named, options, !named)) {
      found.push({ ...m, start: m.start + start, end: m.end + start });
    }
    // `"color: red; border: 1px solid #333"`, or a css`` template: within the value of a colour
    // property written out in the string, a bare colour word or a digits-only hex is a colour.
    if (!named && value.includes(":")) {
      for (const d of declarations(value)) {
        if (!isColorProperty(d.property)) continue;
        for (const m of detect(d.value, true, options)) {
          found.push({ ...m, start: m.start + start + d.start, end: m.end + start + d.start });
        }
      }
    }
  };

  /** `named`: this node is the value of a colour property, so `"red"` means the colour. */
  const visit = (node: Node, named: boolean): void => {
    if (SKIP.has(node.type)) return;
    const start = node.start ?? 0;
    const end = node.end ?? 0;

    switch (node.type) {
      case "StringLiteral":
        scanText(start + 1, end - 1, named);
        return;
      case "TemplateElement":
        scanText(start, end, named);
        return;
      case "ObjectProperty":
      case "JSXAttribute": {
        const name = node.type === "JSXAttribute" ? keyName(node.name) : keyName(node.key);
        const colour = name !== undefined && isColorProperty(name);
        if (node.type === "ObjectProperty" && node.computed && isNode(node.key)) {
          visit(node.key, false);
        }
        if (isNode(node.value)) visit(node.value, colour);
        return;
      }
      case "CallExpression": {
        // require("./x.css") and friends name a module, not a value.
        const callee = node.callee as Node | undefined;
        if (callee?.type === "Identifier" && callee.name === "require") return;
        break;
      }
    }

    // Through expression wrappers (`"red" as const`, `cond ? "red" : x`, JSX `{"red"}`) a colour
    // property's value is still that property's value; anything deeper is not.
    const passes =
      named &&
      [
        "TSAsExpression",
        "TSSatisfiesExpression",
        "TSNonNullExpression",
        "ParenthesizedExpression",
        "ConditionalExpression",
        "LogicalExpression",
        "JSXExpressionContainer",
        "TemplateLiteral",
      ].includes(node.type);

    for (const [key, child] of Object.entries(node)) {
      if (key === "loc" || key === "comments" || key === "leadingComments") continue;
      if (key === "trailingComments" || key === "innerComments" || key === "extra") continue;
      if (Array.isArray(child)) {
        for (const c of child) if (isNode(c)) visit(c, passes);
      } else if (isNode(child)) {
        // A conditional's test is not the property's value; its branches are.
        visit(child, passes && !(node.type === "ConditionalExpression" && key === "test"));
      }
    }
  };

  visit(ast, false);
  return dedupe(found);
}

function dedupe(matches: Match[]): Match[] {
  const seen = new Set<string>();
  return matches
    .sort((a, b) => a.start - b.start || a.end - b.end)
    .filter((m) => {
      const key = `${m.start}:${m.rule}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
}

/**
 * Cheap pre-check: a file with none of these substrings cannot hold a finding, so it is not
 * parsed at all. Most files in a component tree are skipped this way.
 */
const CANDIDATE =
  /#[0-9a-fA-F]{3}|\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)\(|-\[|\[[\w-]+:|colou?r|fill|stroke|background|border|outline|shadow|decoration/i;

export function scanSource(text: string, file: string, options: DetectOptions): Match[] {
  const language = languageOf(file);
  if (language === undefined || !CANDIDATE.test(text)) return [];
  return language === "css" ? scanCss(text, options) : scanScript(text, language, options);
}
