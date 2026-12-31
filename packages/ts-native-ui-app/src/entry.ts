// What the program needs to know of an app before it is compiled: its component, its stylesheets and the fonts they ask for.
import { dirname, relative, resolve } from "path";
import ts from "typescript";
import { isCssModulePath, resolveCompilerModule } from "@meedwire/ts-native-compiler/provider";
import { classesNamed, sourcesOf } from "./app-sources.ts";
import { unsupportedCss } from "./engine-in-bun.ts";
import { asksForFile, fontFaces, fontFiles, unquoted } from "./font-faces.ts";

export interface Entry {
  // The entry exports a component: it is the whole app. Without one the app is the pages of `app/`.
  component: boolean;
  // It has `ntui_*` functions of its own, so it is not an app of this engine.
  ownHost: boolean;
  cssSpecifiers: string[];
}

export function refuseEntry(message: string): never { throw new Error(`[compile] [ts-native-ui-engine] ${message}`); }

export function relativeModuleSpecifier(fromFile: string, toFile: string): string {
  const path = relative(dirname(fromFile), toFile).replaceAll("\\", "/");
  return path.startsWith(".") ? path : `./${path}`;
}

const has = (node: ts.Node, kind: ts.SyntaxKind): boolean => ts.canHaveModifiers(node) && ts.getModifiers(node)?.some((modifier) => modifier.kind === kind) === true;

function exportedConstants(source: ts.SourceFile): { name: string; statement: ts.VariableStatement; value: ts.Expression | undefined }[] {
  return source.statements.flatMap((statement) => !ts.isVariableStatement(statement) || !has(statement, ts.SyntaxKind.ExportKeyword) ? [] :
    statement.declarationList.declarations.flatMap((one) => ts.isIdentifier(one.name) ? [{ name: one.name.text, statement, value: one.initializer }] : []));
}

export function readEntry(path: string, text: string): Entry {
  const source = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX), entry: Entry = { component: false, ownHost: false, cssSpecifiers: [] };
  for (const statement of source.statements) {
    if (ts.isImportDeclaration(statement)) {
      const from = statement.moduleSpecifier;
      if (!ts.isStringLiteral(from) || !isCssModulePath(from.text)) continue;
      if (statement.importClause) refuseEntry(`a stylesheet is imported with no name: import "${from.text}" (${path})`);
      entry.cssSpecifiers.push(from.text);
    } else if (ts.isFunctionDeclaration(statement) && has(statement, ts.SyntaxKind.ExportKeyword)) {
      if (has(statement, ts.SyntaxKind.DefaultKeyword)) entry.component = true;
      else if (statement.name?.text.startsWith("ntui_")) entry.ownHost = true;
    }
  }
  for (const { name } of exportedConstants(source)) {
    if (name === "fonts") refuseEntry(`fonts are declared in the CSS, with @font-face, not by \`export const fonts\` (${path})`);
    if (name.startsWith("ntui_")) entry.ownHost = true;
  }
  return entry;
}

// `export const redirectTo = "/orders"` in the page of "/": the app starts in the other one.
export function rootRedirect(file: string): string | undefined {
  const source = ts.createSourceFile(file, ts.sys.readFile(file) ?? "", ts.ScriptTarget.Latest, false, ts.ScriptKind.TSX);
  const found = exportedConstants(source).find((one) => one.name === "redirectTo");
  if (found === undefined) return undefined;
  if (!(found.statement.declarationList.flags & ts.NodeFlags.Const) || !found.value || !ts.isStringLiteral(found.value)) refuseEntry(`redirectTo has to be a constant with the address written in it (${file})`);
  return found.value.text;
}

// The text of the stylesheets, one after the other, and the folders they are in (an address in `url()` is from there). REFUSES: what the engine would
// ignore stops here; the support map draws it to see what comes out.
export function readStylesheets(entry: string, specifiers: readonly string[], options: ts.CompilerOptions, projectRoot: string, refuses = true): { css: string; dirs: string[] } {
  const parts: string[] = [], dirs: string[] = [], refused: string[] = [];
  for (const moduleName of specifiers) {
    const file = resolveCompilerModule({ moduleName, containingFile: entry, compilerOptions: options, resolutionHost: ts.sys, projectRoot })?.resolvedFileName;
    const text = file && isCssModulePath(file) ? ts.sys.readFile(file) : undefined;
    if (!file || text === undefined) refuseEntry(`stylesheet not found: ${moduleName}`);
    for (const block of fontFaces(text)) if (asksForFile(block) && fontFiles(block).length === 0) refuseEntry(`@font-face needs a file of the app in src: a TTF, WOFF or WOFF2 (${file})`);
    // The stylesheet of a package is for every app: only what this one uses of it counts.
    const named = file.split(/[\\/]/).includes("node_modules") ? classesNamed(sourcesOf(dirname(entry))) : undefined;
    if (refuses) for (const { line, text: said, why, rule } of unsupportedCss(text)) if (named === undefined || named(rule)) refused.push(`\n  ${file}:${line}: ${said} - ${why}`);
    parts.push(fromAppFolder(text, dirname(file), dirname(entry)));
    dirs.push(dirname(file));
  }
  if (refused.length > 0) refuseEntry(`CSS that would do nothing:${refused.join("")}`);
  return { css: parts.join("\n"), dirs };
}

// An address in a stylesheet is from the folder of the stylesheet, and one the app reads while it runs is from its own. Only what is in
// `assets` goes with the app, and a svg, that is part of the program.
function fromAppFolder(css: string, from: string, app: string): string {
  return css.replace(/\/\*[\s\S]*?\*\/|@font-face\s*\{[^}]*\}|url\(\s*("[^"]*"|'[^']*'|[^)"']*)\s*\)/gi, (whole: string, address: string | undefined) => {
    if (address === undefined && whole.startsWith("@")) return from === app ? whole : fontsFromAppFolder(whole, from, app);
    const path = address === undefined ? "" : unquoted(address);
    if (path === "" || /^(?:[a-z][a-z0-9+.-]*:|\/\/|#)/i.test(path)) return whole;
    const near = resolve(from, path), file = path.startsWith("/") || !ts.sys.fileExists(near) ? resolve(app, path.replace(/^\//, "")) : near, own = relative(app, file).replaceAll("\\", "/");
    if (!ts.sys.fileExists(file)) console.warn(`[compile] [ts-native-ui-engine] warning: url(${path}) was not found, from ${from} nor from ${app}`);
    else if (!own.endsWith(".svg") && !own.startsWith("assets/")) console.warn(`[compile] [ts-native-ui-engine] warning: ${own} is not in the assets folder of the app, so it does not go with it`);
    return `url("${own}")`;
  });
}
// The file of a font goes in the program, wherever it is: two libraries may have one with the same name.
function fontsFromAppFolder(block: string, from: string, app: string): string {
  return block.replace(/url\(\s*("[^"]*"|'[^']*'|[^)"']*)\s*\)/gi, (whole: string, address: string) => {
    const file = resolve(from, unquoted(address).replace(/[?#].*$/, ""));
    return ts.sys.fileExists(file) ? `url("${relative(app, file).replaceAll("\\", "/")}")` : whole;
  });
}
