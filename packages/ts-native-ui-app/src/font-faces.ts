// The `@font-face` rules of an app: which file each one is read from, and which letters of it the app shows. For the program (`app-font-module.ts`) and
// for a page that runs in Bun (`scripts/lib/example-page.ts`), that have to give the same answer.
import { closeSync, existsSync, openSync, readSync } from "node:fs";
import { resolve } from "node:path";
import ts from "typescript";
import { classesNamed } from "./app-sources.ts";
import type { PointRange } from "./font-bake/join-fonts.ts";

export interface AppFontDeclaration {
  family: string;
  // As the stylesheet says it, without what comes after `?` or `#`: the name the program knows the font by.
  assetPath: string;
  weight: number;
  style: string;
  // The files of a face that has more than one, or a `unicode-range`, in the order of the stylesheet. `assetPath` is then the name of them all.
  parts?: readonly FontFile[];
}
export interface FontFile { assetPath: string; ranges?: readonly PointRange[] }

const withoutComments = (css: string): string => css.replace(/\/\*[\s\S]*?\*\//g, "");
export const unquoted = (text: string): string => text.trim().replace(/^(["'])(.*)\1$/, "$2");
export function fontFaces(css: string): string[] { return [...withoutComments(css).matchAll(/@font-face\s*\{((?:"[^"]*"|'[^']*'|[^}"'])*)\}/gi)].map((match) => match[1]!); }
// Of two with the same name the last one counts: the libraries write one `src` for the browsers of before and another after it.
function descriptor(block: string, name: string): string | undefined {
  const all = [...block.matchAll(new RegExp(`(?:^|[;\\s])${name}\\s*:\\s*((?:"[^"]*"|'[^']*'|url\\([^)]*\\)|[^;"'])+)`, "gi"))];
  return unquoted(all[all.length - 1]?.[1] ?? "") || undefined;
}
const FORMAT = /^(?:truetype|opentype|woff2?)(?:-variations)?$/, OLD = /\.(?:eot|svgz?)$/i;
/** The files of `src` that the engine may read, in their order. */
export function fontFiles(block: string): string[] {
  return [...(descriptor(block, "src") ?? "").matchAll(/url\(\s*("[^"]*"|'[^']*'|[^)]*)\s*\)(?:\s*format\(\s*([^)]*)\s*\))?/gi)].flatMap((match) => {
    const path = unquoted(match[1]!).replace(/^asset:\/\/|^file:\/\/\/android_asset\//, "").replace(/[?#].*$/, ""), format = match[2] === undefined ? undefined : unquoted(match[2]).toLowerCase();
    if (path === "" || /^(?:https?:|data:|file:|\/\/)/i.test(path) || (format === undefined ? OLD.test(path) : !FORMAT.test(format))) return [];
    return [path.replace(/^\//, "")];
  });
}
export const asksForFile = (block: string): boolean => /url\(/i.test(descriptor(block, "src") ?? "");

// The curves of CFF are not read: another file of the list may have the same letters in the ones of a TTF.
function isCubic(file: string): boolean {
  const start = Buffer.alloc(4), open = openSync(file, "r");
  try { readSync(open, start, 0, 4, 0); } finally { closeSync(open); }
  return start.toString("latin1") === "OTTO";
}
export function fontFileIn(dirs: readonly string[], path: string): string | undefined { return dirs.map((dir) => resolve(dir, path)).find((file) => existsSync(file)); }

/** What `unicode-range` says; nothing when it leaves no letter out. */
export function unicodeRange(said: string | undefined): PointRange[] | undefined {
  const ranges = [...(said ?? "").matchAll(/u\+([0-9a-f]*)(\?*)(?:-([0-9a-f]+))?/gi)].map(([, from, any, to]): PointRange => {
    const open = (digit: string): number => Number.parseInt(from + digit.repeat(any!.length) || "0", 16);
    return [open("0"), to === undefined ? open("f") : Number.parseInt(to, 16)];
  });
  return ranges.length === 0 || ranges.some(([from, to]) => from === 0 && to >= 0x10ffff) ? undefined : ranges;
}

/** Each face with the first file of its `src` that is there, in one of DIRS; the first one when none is, for the warning to say it. */
export function fontDeclarations(css: string, dirs: readonly string[] = []): AppFontDeclaration[] {
  const byFace = new Map<string, AppFontDeclaration>();
  for (const block of fontFaces(css)) {
    const family = descriptor(block, "font-family"), files = fontFiles(block), there = files.filter((path) => fontFileIn(dirs, path) !== undefined);
    const assetPath = there.find((path) => !isCubic(fontFileIn(dirs, path)!)) ?? there[0] ?? files[0];
    if (family === undefined || assetPath === undefined) continue;
    const said = descriptor(block, "font-weight"), weight = said === undefined ? 400 : Number(said) || (said === "bold" ? 700 : 400), style = descriptor(block, "font-style") ?? "normal";
    // Two rules of the same face are one font, each with its letters (CSS Fonts 4 §11.5); the same file again is the one that counts.
    const key = `${family}::${weight}::${style}`, before = byFace.get(key), ranges = unicodeRange(descriptor(block, "unicode-range")), file: FontFile = ranges === undefined ? { assetPath } : { assetPath, ranges };
    const parts = [...(before === undefined ? [] : before.parts ?? [{ assetPath: before.assetPath }]).filter((part) => part.assetPath !== assetPath || String(part.ranges) !== String(ranges)), file];
    byFace.set(key, parts.length === 1 && ranges === undefined ? { family, assetPath, weight, style }
      : { family, assetPath: parts.map((part) => part.assetPath + (part.ranges === undefined ? "" : ` ${part.ranges.map((range) => range.map((point) => point.toString(16)).join("-")).join()}`)).join(" + "), weight, style, parts });
  }
  return [...byFace.values()];
}

// One rule of a stylesheet, or what is in it: what comes before a brace and the text up to its end, with the strings whole.
const RULE = /((?:"(?:\\[\s\S]|[^"\\])*"|'(?:\\[\s\S]|[^'\\])*'|[^{}"';])*)\{((?:"(?:\\[\s\S]|[^"\\])*"|'(?:\\[\s\S]|[^'\\])*'|[^{}"'])*)\}/g;
export const isPrivate = (point: number): boolean => (point >= 0xe000 && point <= 0xf8ff) || (point >= 0xf0000 && point <= 0x10fffd);

const NAMES = /[\w-]+/g;
/** What the app may write in a font of icons: the words of the strings and of the texts of its code, and of the `content` of its stylesheet. */
export function namedWords(css: string, sources: readonly string[]): Set<string> {
  const words = new Set<string>(), add = (text: string): void => { for (const [word] of text.matchAll(NAMES)) words.add(word); };
  const visit = (node: ts.Node): void => {
    if (ts.isImportDeclaration(node)) return;
    if (ts.isStringLiteralLike(node) || ts.isJsxText(node) || ts.isTemplateHead(node) || ts.isTemplateMiddleOrTemplateTail(node)) add(node.text);
    ts.forEachChild(node, visit);
  };
  for (const text of sources) visit(ts.createSourceFile("app.tsx", text, ts.ScriptTarget.Latest, false, ts.ScriptKind.TSX));
  const named = classesNamed(sources);
  for (const [, selectors, body] of withoutComments(css).matchAll(RULE)) if (named(selectors!)) for (const said of body!.matchAll(/(["'])(.*?)\1/g)) add(said[2]!);
  return words;
}

/**
 * The letters out of ASCII that an app names, which are the ones of its fonts that go in the program. In the code: written as they are, `\uE900`,
 * `\u{E900}`, `&#xE900;`, and, in a file that makes letters of numbers, the numbers of private use. In the stylesheet: as they are or `\e900`, but for the
 * rules of classes that the code does not have (`classesNamed`).
 */
export function namedPoints(css: string, sources: readonly string[]): Set<number> {
  const points = new Set<number>(), add = (point: number): void => { if (point > 126 && point <= 0x10ffff) points.add(point); };
  for (const text of sources) {
    for (const letter of text.match(/[^\x00-\x7e]/gu) ?? []) add(letter.codePointAt(0)!);
    // A letter past U+FFFF is written in two halves.
    for (const [said] of text.matchAll(/(?:\\u[0-9a-f]{4})+/gi)) for (const letter of String.fromCharCode(...said.slice(2).split(/\\u/i).map((one) => Number.parseInt(one, 16)))) add(letter.codePointAt(0)!);
    for (const match of text.matchAll(/\\u\{([0-9a-f]+)\}|\\x([0-9a-f]{2})|&#x([0-9a-f]+);/gi)) add(Number.parseInt(match[1] ?? match[2] ?? match[3]!, 16));
    for (const match of text.matchAll(/&#(\d+);/g)) add(Number(match[1]));
    if (/\bfrom(?:CodePoint|CharCode)\b/.test(text)) for (const [said] of text.matchAll(/\b(?:0x[0-9a-f]+|\d{5,7})\b/gi)) if (isPrivate(Number(said))) add(Number(said));
  }
  const named = classesNamed(sources);
  for (const match of withoutComments(css).matchAll(RULE)) {
    const body = match[2]!;
    if (!/\\[0-9a-f]|[^\x00-\x7e]/i.test(body)) continue;
    if (!named(match[1]!)) continue;
    for (const letter of body.match(/[^\x00-\x7e]/gu) ?? []) add(letter.codePointAt(0)!);
    for (const one of body.matchAll(/\\([0-9a-f]{1,6})/gi)) add(Number.parseInt(one[1]!, 16));
  }
  return points;
}
