/**
 * The globals of the web that a package gives, as `BroadcastChannel` or `navigator.locks`. The package says them in its package.json, each with the
 * module that exports it by the last word of the name:
 *
 *   "nativeCompiler": { "globals": { "BroadcastChannel": "./src/broadcast-channel.ts", "navigator.locks": "./src/locks.ts" } }
 *
 * A file has them when the nearest package.json above it depends on that package. One that names a global and declares nothing with that name gets
 * its import after the last line, as with the runtime of the JSX, so every position of the file stays and one that names none is not touched.
 * `navigator` is an object with the members that the file names, and no other: what is not named is not in the program.
 *
 * `new URL("./worker.ts", import.meta.url)` is here too: the bundlers of the web take it as the address of a file of the program, and so does this.
 * That file is in the program, and runs once, before the one that names it.
 */
import ts from "typescript";
import { dirname, join, relative } from "node:path";

/** A module that is written for the program: its path says all that is in it, so nobody has to keep it. */
const WRITTEN = "/.native-globals/", URL_NAME = "__ntsc_file_url", CODE = /^\.{1,2}\/.*\.[mc]?[jt]sx?$/;

type ReadFile = (path: string) => string | undefined;
interface GivenGlobal { readonly module: string; readonly root: string }
type Given = ReadonlyMap<string, GivenGlobal>;

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const slashes = (path: string): string => path.replaceAll("\\", "/");
const lastWord = (name: string): string => name.slice(name.lastIndexOf(".") + 1);

function readRecord(readFile: ReadFile, path: string): Record<string, unknown> {
  const text = readFile(path);
  if (text === undefined) return {};
  const { config }: { config?: unknown } = ts.parseConfigFileTextToJson(path, text);
  return isRecord(config) ? config : {};
}
function globalsOf(readFile: ReadFile, root: string): [name: string, given: GivenGlobal][] {
  const about = readRecord(readFile, join(root, "package.json")).nativeCompiler, globals = isRecord(about) ? about.globals : undefined;
  if (!isRecord(globals)) return [];
  return Object.entries(globals).flatMap(([name, module]): [string, GivenGlobal][] => typeof module === "string" ? [[name, { module: slashes(join(root, module)), root: slashes(root) }]] : []);
}

/** The text of a module of this file, by its path; `undefined` when the path is not of one. */
export function writtenGlobal(path: string, readFile: ReadFile): string | undefined {
  const at = slashes(path).indexOf(WRITTEN);
  // Not `locks.macos.ts`: what is written here is the same for every system, and the module it takes may have one for each.
  if (at < 0 || !/(?:\/url\/.+\.[mc]?[jt]sx?|\/\w+\/[\w+$]+)\.ts$/.test(slashes(path).slice(at)) || /\.[mc]?[jt]sx?\.\w+\.ts$/.test(path)) return undefined;
  const [kind = "", ...rest] = slashes(path).slice(at + WRITTEN.length, -".ts".length).split("/");
  if (kind === "url") return `export const ${URL_NAME} = ${JSON.stringify(new URL(rest.map(encodeURIComponent).join("/"), "app:///").href)};\n`;
  const known = new Map(globalsOf(readFile, slashes(path).slice(0, at))), members = (rest[0] ?? "").split("+");
  const imports = members.map((member) => `import { ${member} } from ${JSON.stringify(known.get(`${kind}.${member}`)?.module ?? "")};\n`);
  return `${imports.join("")}export const ${kind} = { ${members.join(", ")} };\n`;
}

/** One per compilation: `packageRoot` finds a package by its name, from a file that depends on it. */
export function createGlobalImporter(readFile: ReadFile, packageRoot: (name: string, fromFile: string) => string | undefined): (source: ts.SourceFile) => ts.SourceFile {
  const known = new Map<string, { folder: string; given: Given }>();
  const givenTo = (folder: string): { folder: string; given: Given } => {
    const before = known.get(folder);
    if (before !== undefined) return before;
    const path = join(folder, "package.json"), parent = dirname(folder);
    const found = readFile(path) !== undefined ? { folder, given: read(path) } : parent === folder ? { folder, given: new Map() } : givenTo(parent);
    known.set(folder, found);
    return found;
  };
  const read = (path: string): Given => {
    const about = readRecord(readFile, path), names = [about.dependencies, about.devDependencies].flatMap((one) => isRecord(one) ? Object.keys(one) : []);
    return new Map([...new Set(names)].sort().flatMap((name) => {
      const root = packageRoot(name, path);
      return root === undefined ? [] : globalsOf(readFile, root);
    }));
  };

  return (source) => {
    if (source.isDeclarationFile || slashes(source.fileName).includes(WRITTEN)) return source;
    const about = givenTo(dirname(ts.sys.resolvePath(source.fileName)));
    const wanted = new Map([...about.given].filter(([name]) => source.text.includes(name.split(".")[0]!)));
    const hasUrl = source.text.includes("import.meta.url");
    if (wanted.size === 0 && !hasUrl) return source;
    const { named, blank, addresses, files } = readFileOf(source, new Set([...wanted.keys()].map((name) => name.split(".")[0]!)), hasUrl);
    const lines: string[] = [];
    for (const [name, members] of named) {
      const whole = wanted.get(name);
      if (whole !== undefined) { lines.push(`import { ${name} } from ${JSON.stringify(whole.module)};`); continue; }
      const all = [...wanted.keys()].filter((one) => one.startsWith(`${name}.`)).map(lastWord);
      // With the object itself in the hand of the program, any of them may be asked.
      const used = members.has("") ? all : all.filter((member) => members.has(member)), root = wanted.get(`${name}.${used[0] ?? ""}`)?.root;
      if (root !== undefined) lines.push(`import { ${name} } from ${JSON.stringify(`${root}${WRITTEN}${name}/${used.sort().join("+")}.ts`)};`);
    }
    if (addresses.length > 0) lines.push(`import { ${URL_NAME} } from ${JSON.stringify(`${slashes(about.folder)}${WRITTEN}url/${slashes(relative(about.folder, ts.sys.resolvePath(source.fileName)))}.ts`)};`);
    for (const file of files) lines.push(`import ${JSON.stringify(file)};`);
    if (lines.length === 0) return source;
    let text = source.text;
    for (const { pos, end } of blank) text = text.slice(0, pos) + text.slice(pos, end).replace(/[^\n]/g, " ") + text.slice(end);
    // The name has the length of what it takes the place of.
    for (const at of addresses) text = text.slice(0, at) + URL_NAME + text.slice(at + URL_NAME.length);
    return ts.createSourceFile(source.fileName, `${text}\n${lines.join("\n")}\n`, source.languageVersion, true);
  };
}

interface Named {
  /** The globals that the file names, with the members asked of each: `""` is the object itself. */
  readonly named: Map<string, Set<string>>;
  /** `declare const self: ServiceWorkerGlobalScope`, and the library that has it: how a file of the web says what is given here. */
  readonly blank: { pos: number; end: number }[];
  /** Where `import.meta.url` is, and the files whose address is made of it. */
  readonly addresses: number[];
  readonly files: Set<string>;
}

function readFileOf(source: ts.SourceFile, names: ReadonlySet<string>, hasUrl: boolean): Named {
  const named: Named["named"] = new Map(), blank: Named["blank"] = [], addresses: number[] = [], files = new Set<string>();
  const add = (name: string, member: string): void => { const all = named.get(name) ?? new Set(); all.add(member); named.set(name, all); };
  const visit = (node: ts.Node, parent: ts.Node, hidden: ReadonlySet<string>): void => {
    if (isGivenHere(node, names)) { blank.push({ pos: node.getStart(source), end: node.end }); return; }
    const own = declaredIn(node).filter((name) => names.has(name)), hides = own.length === 0 ? hidden : new Set([...hidden, ...own]);
    if (ts.isIdentifier(node) && names.has(node.text) && !hides.has(node.text) && isReference(node, parent)) add(node.text, memberOf(node, parent));
    // `"locks" in navigator`: how a page asks whether the browser has it.
    if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.InKeyword && ts.isStringLiteralLike(node.left) && ts.isIdentifier(node.right) && names.has(node.right.text) && !hides.has(node.right.text)) {
      add(node.right.text, node.left.text);
      return;
    }
    const file = hasUrl ? addressOf(node, source) : undefined;
    if (file !== undefined) { files.add(file.path); addresses.push(file.base.getStart(source)); }
    ts.forEachChild(node, (child) => visit(child, node, hides));
  };
  visit(source, source, new Set());
  if (blank.length > 0) for (const { pos, end } of source.libReferenceDirectives) blank.push(lineOf(source.text, pos, end));
  return { named, blank, addresses, files };
}

const lineOf = (text: string, pos: number, end: number): { pos: number; end: number } => ({ pos: text.lastIndexOf("\n", pos) + 1, end: text.indexOf("\n", end) < 0 ? text.length : text.indexOf("\n", end) });

/** `new URL("./worker.ts", import.meta.url)`. */
function addressOf(node: ts.Node, source: ts.SourceFile): { path: string; base: ts.Expression } | undefined {
  if (!ts.isNewExpression(node) || !ts.isIdentifier(node.expression) || node.expression.text !== "URL") return undefined;
  const [path, base] = node.arguments ?? [];
  if (path === undefined || !ts.isStringLiteralLike(path) || !CODE.test(path.text)) return undefined;
  const isHere = base !== undefined && ts.isPropertyAccessExpression(base) && base.name.text === "url" && ts.isMetaProperty(base.expression) && base.end - ts.skipTrivia(source.text, base.pos) === URL_NAME.length;
  return isHere ? { path: path.text, base } : undefined;
}

const isAmbient = (node: ts.Node): boolean => ts.canHaveModifiers(node) && ts.getModifiers(node)?.some((one) => one.kind === ts.SyntaxKind.DeclareKeyword) === true;
function isGivenHere(node: ts.Node, names: ReadonlySet<string>): boolean {
  if (!isAmbient(node)) return false;
  const made = ts.isVariableStatement(node) ? node.declarationList.declarations.map((one) => one.name) : ts.isFunctionDeclaration(node) || ts.isClassDeclaration(node) ? [node.name] : [];
  return made.length > 0 && made.every((name) => name !== undefined && ts.isIdentifier(name) && names.has(name.text));
}

/** The member that is asked of the object, or `""`. */
function memberOf(node: ts.Identifier, parent: ts.Node): string {
  if (ts.isPropertyAccessExpression(parent) && parent.expression === node) return parent.name.text;
  if (ts.isQualifiedName(parent) && parent.left === node) return parent.right.text;
  return "";
}

/** Whether the word is a use of the name, and not one of a member, of a key or of a declaration. */
function isReference(node: ts.Identifier, parent: ts.Node): boolean {
  if (ts.isShorthandPropertyAssignment(parent)) return true;
  if (ts.isQualifiedName(parent)) return parent.left === node;
  if (ts.isBindingElement(parent) && parent.propertyName === node) return false;
  if (ts.isImportSpecifier(parent) || ts.isExportSpecifier(parent) || ts.isLabeledStatement(parent) || ts.isBreakOrContinueStatement(parent) || ts.isMetaProperty(parent)) return false;
  return !("name" in parent && parent.name === node);
}

function namesIn(name: ts.BindingName): string[] {
  return ts.isIdentifier(name) ? [name.text] : name.elements.flatMap((one) => ts.isOmittedExpression(one) ? [] : namesIn(one.name));
}
/** What the node declares for what is inside it. A `var` of an inner block counts for that block only: the file has then an import that it does not use. */
function declaredIn(node: ts.Node): string[] {
  const own = ts.isSourceFile(node) || ts.isBlock(node) || ts.isModuleBlock(node) || ts.isCaseOrDefaultClause(node) ? node.statements.flatMap(declaredBy) : [];
  if (ts.isFunctionLike(node)) own.push(...node.parameters.flatMap((one) => namesIn(one.name)));
  if ((ts.isFunctionLike(node) || ts.isClassLike(node)) && node.typeParameters !== undefined) own.push(...node.typeParameters.map((one) => one.name.text));
  if ((ts.isFunctionExpression(node) || ts.isClassExpression(node)) && node.name !== undefined) own.push(node.name.text);
  if ((ts.isForStatement(node) || ts.isForOfStatement(node) || ts.isForInStatement(node)) && node.initializer !== undefined && ts.isVariableDeclarationList(node.initializer)) {
    own.push(...node.initializer.declarations.flatMap((one) => namesIn(one.name)));
  }
  if (ts.isCatchClause(node) && node.variableDeclaration !== undefined) own.push(...namesIn(node.variableDeclaration.name));
  return own;
}
function declaredBy(statement: ts.Statement): string[] {
  if (isAmbient(statement)) return [];
  if (ts.isVariableStatement(statement)) return statement.declarationList.declarations.flatMap((one) => namesIn(one.name));
  if (ts.isImportDeclaration(statement)) {
    const { name, namedBindings } = statement.importClause ?? {};
    const many = namedBindings === undefined ? [] : ts.isNamespaceImport(namedBindings) ? [namedBindings.name.text] : namedBindings.elements.map((one) => one.name.text);
    return name === undefined ? many : [name.text, ...many];
  }
  const isNamed = ts.isFunctionDeclaration(statement) || ts.isClassDeclaration(statement) || ts.isInterfaceDeclaration(statement) || ts.isTypeAliasDeclaration(statement) || ts.isEnumDeclaration(statement) || ts.isImportEqualsDeclaration(statement);
  return isNamed && statement.name !== undefined ? [statement.name.text] : [];
}
