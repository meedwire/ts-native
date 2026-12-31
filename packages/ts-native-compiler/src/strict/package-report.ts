/**
 * Why a package does not compile, and what to do about it.
 *
 * A dependency never loosens TS Native Strong. When an import needs the code of a package and there is no TypeScript in
 * it, the JavaScript that would run is read here, only to be judged: nothing of it goes into the program. Each kind of
 * thing that keeps it out is said once, with its first place and how many there are, and then how to fork it.
 */
import type {} from "../typescript-internals.ts";
import { isBuiltin } from "module";
import { basename } from "path";
import ts from "typescript";
import { nodeModulesPackageOf, packageNameOf, readPackageSource, workspaceFolder } from "../pipeline/workspace-modules.ts";
import { collectTsNativeStrongViolations } from "./native-strong.ts";

export interface Incompatibility {
  message: string;
  file: string;
  line: number;
  column: number;
  /** In how many places the package does it; the one above is the first. */
  count: number;
}

export interface PackageReport {
  found: Incompatibility[];
  /** The files that would run, and the other packages they belong to. */
  files: number;
  dependencies: string[];
}

const NOCHECK = /^([ \t]*\/\/+[ \t]*)@ts-nocheck/m;
const JAVASCRIPT = /\.[cm]?jsx?$/;

/** Reads the JavaScript behind `specifiers`, all of one package, as if it were the program's. */
export function reportPackage(params: {
  specifiers: readonly string[];
  importer: string;
  compilerOptions: ts.CompilerOptions;
  typeRoots: readonly string[];
  nativeModules: ReadonlySet<string>;
}): PackageReport {
  const options: ts.CompilerOptions = { ...params.compilerOptions, allowJs: true, checkJs: true, noDtsResolution: true, maxNodeModuleJsDepth: 100 };
  const host = ts.createCompilerHost(options, true);
  const readFile = host.readFile.bind(host), unchecked = new Set<string>();
  host.getSourceFile = (fileName, languageVersion) => {
    const text = readFile(fileName);
    if (text === undefined) return undefined;
    const nocheck = JAVASCRIPT.test(fileName) && NOCHECK.test(text);
    if (nocheck) unchecked.add(fileName);
    // Blanked in place: the checker reads the file, and every position stays.
    return ts.createSourceFile(fileName, nocheck ? text.replace(NOCHECK, (all: string, slashes: string) => slashes + " ".repeat(all.length - slashes.length)) : text, languageVersion, true);
  };
  const entries = params.specifiers.flatMap((specifier) => ts.resolveModuleName(specifier, params.importer, options, host).resolvedModule?.resolvedFileName ?? []);
  if (entries.length === 0) return { found: [], files: 0, dependencies: [] };

  const program = ts.createProgram([...entries, ...params.typeRoots], options, host);
  const own = packageNameOf(params.specifiers[0] ?? "");
  const isOwn = (source: ts.SourceFile): boolean => nodeModulesPackageOf(source.fileName) === own;
  const read = program.getSourceFiles().filter((source) => !source.isDeclarationFile);
  const sources = [...read.filter(isOwn), ...read.filter((source) => !isOwn(source))];

  const kinds = new Map<string, Incompatibility>();
  const add = (message: string, file: string, line: number, column: number): void => {
    // The same rule for another name is the same kind of thing.
    const kind = message.replace(/"[^"]*"|'[^']*'/g, '""'), known = kinds.get(kind);
    if (known === undefined) kinds.set(kind, { message, file, line, column, count: 1 });
    else known.count++;
  };
  const addAt = (message: string, source: ts.SourceFile, position: number): void => {
    const { line, character } = source.getLineAndCharacterOfPosition(position);
    add(message, source.fileName, line + 1, character + 1);
  };

  const ofNode = new Set<string>();
  for (const source of sources) {
    if (unchecked.has(source.fileName)) addAt("`@ts-nocheck` desliga a verificação de tipos do arquivo", source, readFile(source.fileName)?.search(NOCHECK) ?? 0);
    for (const { node, message } of whatOnlyJavaScriptHas(source, params.nativeModules)) {
      addAt(message, source, node.getStart(source));
      if (ts.isStringLiteralLike(node)) ofNode.add(`${source.fileName}:${node.getStart(source)}`);
    }
  }
  for (const { message, file, line, column } of collectTsNativeStrongViolations({ program, sources })) add(message, file, line, column);
  for (const source of sources) {
    for (const { category, code, start = 0, messageText } of [...program.getSyntacticDiagnostics(source), ...program.getSemanticDiagnostics(source)]) {
      if (category !== ts.DiagnosticCategory.Error || ofNode.has(`${source.fileName}:${start}`)) continue;
      addAt(`TS${code}: ${ts.flattenDiagnosticMessageText(messageText, "\n")}`, source, start);
    }
  }
  const dependencies = new Set(sources.flatMap((source) => (isOwn(source) ? [] : nodeModulesPackageOf(source.fileName) ?? [])));
  return { found: [...kinds.values()], files: sources.length, dependencies: [...dependencies] };
}

/** What the validator of TypeScript sources never meets: modules of Node, CommonJS, and `any` written in a comment. */
function whatOnlyJavaScriptHas(source: ts.SourceFile, nativeModules: ReadonlySet<string>): { node: ts.Node; message: string }[] {
  const out: { node: ts.Node; message: string }[] = [];
  const commonJs = "CommonJS (`require`, `exports`) não existe no ts-native; use import e export";
  const imported = (specifier: ts.Expression | undefined): void => {
    if (specifier === undefined || !ts.isStringLiteralLike(specifier) || !isBuiltin(specifier.text)) return;
    const native = `native:${specifier.text.replace(/^node:/, "")}`;
    out.push({ node: specifier, message: `"${specifier.text}" é do Node; ${nativeModules.has(native) ? `use ${native}` : "o ts-native não tem um módulo igual"}` });
  };
  const inComment = (node: ts.Node): void => {
    if (node.kind === ts.SyntaxKind.AnyKeyword || ts.isJSDocAllType(node) || ts.isJSDocUnknownType(node)) out.push({ node, message: "`any` no JSDoc (`*`, `?` ou `any`) é proibido no modo TS Native Strong; escreva o tipo" });
    ts.forEachChild(node, inComment);
  };
  const visit = (node: ts.Node): void => {
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) imported(node.moduleSpecifier);
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === "require" && node.arguments.length === 1) {
      out.push({ node, message: commonJs });
      imported(node.arguments[0]);
    }
    if (ts.isPropertyAccessExpression(node) && ts.isIdentifier(node.expression) &&
      (node.expression.text === "exports" || (node.expression.text === "module" && node.name.text === "exports"))) out.push({ node, message: commonJs });
    for (const comment of ts.getJSDocCommentsAndTags(node)) if (ts.isJSDoc(comment) && comment.parent === node) inComment(comment);
    ts.forEachChild(node, visit);
  };
  visit(source);
  return out;
}

/** How to have the package in the project, in TypeScript, under the same name. `specifiers`: how the program imports it. */
export function forkAdvice(name: string, specifiers: readonly string[], importer: string, projectRoot: string): string {
  const folder = workspaceFolder(projectRoot), root = `${folder ?? "packages"}/${basename(name)}`;
  const entries = specifiers.map((specifier) => specifier.slice(name.length + 1))
    .map((path) => (path === "" ? `".": "./src/index.ts"` : `"./${path}": "./src/${path.replace(/\.[cm]?[jt]s$/, "")}.ts"`));
  const from = readPackageSource(name, importer);
  const steps = [
    ...(folder === undefined ? [`no package.json do projeto: "workspaces": ["packages/*"]`] : []),
    `${root}/package.json: { "name": "${name}", "type": "module", "exports": { ${entries.join(", ")} } }`,
    `${root}/src: o código em TypeScript, dentro das regras do Strong${from === undefined ? "" : ` (o original: ${from})`}; mantenha a licença dele`,
  ];
  return `Uma dependência não afrouxa o TS Native Strong. Para usar "${name}", faça um fork no projeto; o import não muda, e o fork vale no lugar do instalado:\n` +
    steps.map((step, index) => `  ${index + 1}. ${step}`).join("\n");
}
