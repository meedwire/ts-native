/**
 * What to say of a name or a member that TypeScript does not find and that exists somewhere else: in a newer JavaScript, in the browser, in Node or in a
 * `native:` module that was not imported. Read only when there is an error to explain: the files of the library that a program does not load are parsed here.
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import ts from "typescript";
import { refusedEntryMember } from "./kept-entries.ts";
import { INSTEAD, memberInsteadOf } from "./lib-members.ts";
import { INSTEAD_OF, insteadOf } from "./library-values.ts";

interface Owner {
  bases: readonly string[];
  /** The most arguments that each member takes; 0 for one that is not called. */
  members: Map<string, number>;
}
interface Library {
  owners: Map<string, Owner>;
  /** The global values, each with the name of its type when it has one. */
  values: Map<string, string | null>;
  types: Set<string>;
}

let whole: Library | null = null;

const countOf = (parameters: ts.NodeArray<ts.ParameterDeclaration>): number => parameters.some((one) => one.dotDotDotToken !== undefined) ? Infinity : parameters.length;

function readInto(library: Library, source: ts.SourceFile, statements: readonly ts.Statement[]): void {
  for (const statement of statements) {
    // `declare global { … }`: how the newest files of the library are written.
    if (ts.isModuleDeclaration(statement) && (statement.flags & ts.NodeFlags.GlobalAugmentation) !== 0 && statement.body !== undefined && ts.isModuleBlock(statement.body)) readInto(library, source, statement.body.statements);
    else if (ts.isInterfaceDeclaration(statement)) {
      const name = statement.name.text, known = library.owners.get(name);
      const bases = statement.heritageClauses?.flatMap((clause) => clause.types.map((one) => one.expression.getText(source))) ?? [];
      const owner: Owner = { bases: [...known?.bases ?? [], ...bases], members: known?.members ?? new Map() };
      for (const member of statement.members) {
        if (member.name === undefined || !ts.isIdentifier(member.name)) continue;
        const taken = ts.isMethodSignature(member) ? countOf(member.parameters) : 0;
        owner.members.set(member.name.text, Math.max(owner.members.get(member.name.text) ?? 0, taken));
      }
      library.owners.set(name, owner);
      library.types.add(name);
    } else if (ts.isTypeAliasDeclaration(statement)) library.types.add(statement.name.text);
    else if (ts.isFunctionDeclaration(statement) && statement.name !== undefined) library.values.set(statement.name.text, null);
    else if (ts.isModuleDeclaration(statement) && ts.isIdentifier(statement.name)) library.values.set(statement.name.text, null);
    else if (ts.isVariableStatement(statement)) {
      for (const { name, type } of statement.declarationList.declarations) {
        if (ts.isIdentifier(name)) library.values.set(name.text, type !== undefined && ts.isTypeReferenceNode(type) ? type.typeName.getText(source) : null);
      }
    }
  }
}

/** All that TypeScript declares of JavaScript and of the browser. */
function wholeLibrary(): Library {
  if (whole !== null) return whole;
  const library: Library = { owners: new Map(), values: new Map(), types: new Set() };
  const folder = dirname(ts.getDefaultLibFilePath({})), seen = new Set<string>();
  const read = (name: string): void => {
    // What Windows Script Host has is of no program of today.
    if (seen.has(name) || name === "scripthost") return;
    seen.add(name);
    const file = join(folder, `lib.${name}.d.ts`), source = ts.createSourceFile(file, readFileSync(file, "utf8"), ts.ScriptTarget.Latest, false);
    for (const reference of source.libReferenceDirectives) read(reference.fileName);
    readInto(library, source, source.statements);
  };
  read("esnext.full");
  whole = library;
  return library;
}

/** The most arguments that a member takes, in the class or in one that it extends; null when there is no such member. */
function memberOfLibrary(owner: string, name: string, library: Library, seen: ReadonlySet<string> = new Set()): number | null {
  const known = library.owners.get(owner);
  if (known === undefined || seen.has(owner)) return null;
  const own = known.members.get(name);
  if (own !== undefined) return own;
  const next = new Set([...seen, owner]);
  for (const base of known.bases) {
    const found = memberOfLibrary(base, name, library, next);
    if (found !== null) return found;
  }
  return null;
}

/** The `native:` module that has a value of this name: the shortest, as `native:timers` before `native:timers/promises`. */
function moduleWith(name: string, checker: ts.TypeChecker): string | null {
  const all = checker.getAmbientModules().filter((module) => {
    const found = module.name.startsWith("\"native:") ? checker.tryGetMemberInModuleExports(name, module) : undefined;
    return found !== undefined && ((found.flags & ts.SymbolFlags.Alias) !== 0 ? checker.getAliasedSymbol(found) : found).flags & ts.SymbolFlags.Value;
  }).map((module) => module.name.slice(1, -1));
  return all.sort((a, b) => a.length - b.length || (a < b ? -1 : 1))[0] ?? null;
}

function unknownName(name: string, checker: ts.TypeChecker): string | null {
  if (INSTEAD_OF.has(name)) return `\`${name}\` não é suportado no ts-native${insteadOf(name, null)}`;
  const module = moduleWith(name, checker);
  if (module !== null) return `\`${name}\` exige import explícito de ${module} (ex.: import { ${name} } from "${module}")`;
  const library = wholeLibrary();
  return library.values.has(name) || library.types.has(name)
    ? `\`${name}\` não existe no ts-native: é um nome do navegador ou de um JavaScript mais novo; se era para ser seu, declare-o ou importe-o` : null;
}

/** The name in the library of the class whose member is read, as `MapConstructor` for `Map.groupBy`. */
function ownersOf(from: ts.Expression, checker: ts.TypeChecker): readonly string[] {
  const type = checker.getApparentType(checker.getNonNullableType(checker.getTypeAtLocation(from))), name = type.symbol?.name;
  const isClass = type.symbol !== undefined && (type.symbol.flags & ts.SymbolFlags.Class) !== 0 && checker.getTypeOfSymbol(type.symbol) === type;
  const ofValue = ts.isIdentifier(from) ? wholeLibrary().values.get(from.text) : undefined;
  return [...name === undefined ? [] : [isClass ? `${name}Constructor` : name], ...ofValue === undefined || ofValue === null || !isDeclaredForUs(from, checker) ? [] : [ofValue]];
}

/** The value is of the library or of a `native:` module, not one of the program with the same name. */
function isDeclaredForUs(node: ts.Expression, checker: ts.TypeChecker): boolean {
  const symbol = checker.getSymbolAtLocation(node), of = symbol !== undefined && (symbol.flags & ts.SymbolFlags.Alias) !== 0 ? checker.getAliasedSymbol(symbol) : symbol;
  return of?.declarations?.every((one) => one.getSourceFile().isDeclarationFile) === true;
}

const META: ReadonlyMap<string, string> = new Map([
  ["url", "o programa é um arquivo só; o caminho dele é `process.execPath`, de native:process"],
  ["dirname", "o programa é um arquivo só; o caminho dele é `process.execPath`, de native:process"],
  ["filename", "o programa é um arquivo só; o caminho dele é `process.execPath`, de native:process"],
  ["env", "use `process.env`, de native:process"],
  ["main", "o programa tem uma entrada só: o que está no arquivo que você compila"],
]);

function unknownMember(node: ts.PropertyAccessExpression, checker: ts.TypeChecker): string | null {
  const { expression: from, name: { text: name } } = node;
  if (ts.isMetaProperty(from)) return `\`import.meta.${name}\` não é suportado no ts-native; ${META.get(name) ?? "não há módulo à parte num programa nativo"}`;
  const entry = refusedEntryMember(node, checker);
  if (entry !== null) return entry;
  const owner = ownersOf(from, checker).find((one) => INSTEAD.has(`${one}.${name}`) || memberOfLibrary(one, name, wholeLibrary()) !== null);
  return owner === undefined ? null : `${owner.replace(/Constructor$/, "")}.${name} ainda não é suportado no modo TS Native Strong; use ${memberInsteadOf(owner, name)}`;
}

/** `data.toLocaleDateString("pt-BR")`: the member is here, with fewer arguments than JavaScript gives it. */
function unknownArguments(node: ts.CallExpression, checker: ts.TypeChecker): string | null {
  if (!ts.isPropertyAccessExpression(node.expression)) return null;
  const { expression: from, name: { text: name } } = node.expression;
  const owner = ownersOf(from, checker).find((one) => (memberOfLibrary(one, name, wholeLibrary()) ?? -1) >= node.arguments.length);
  const taken = checker.getResolvedSignature(node)?.parameters.length ?? 0;
  if (owner === undefined || node.arguments.length <= taken) return null;
  return `${owner.replace(/Constructor$/, "")}.${name} com ${taken === 0 ? "argumentos" : `mais de ${taken} argumento${taken === 1 ? "" : "s"}`} ainda não é suportado no modo TS Native Strong; use ${memberInsteadOf(owner, `${name}(…)`)}`;
}

/** TypeScript: a name that was not found, with or without a guess of what it should be, or that a newer library has. */
const NAMES: ReadonlySet<number> = new Set([2304, 2503, 2552, 2580, 2583, 2584, 2585, 2591, 2592, 2693, 18004]);
const MEMBERS: ReadonlySet<number> = new Set([2339, 2550, 2551]);
const ARGUMENTS: ReadonlySet<number> = new Set([2554, 2555]);

/** What to say in place of an error of TypeScript, or null when its own text is the best there is: a name that exists nowhere. */
export function explainUnknown(diagnostic: ts.Diagnostic, checker: ts.TypeChecker): string | null {
  const { file, start, code } = diagnostic;
  if (file === undefined || start === undefined || !NAMES.has(code) && !MEMBERS.has(code) && !ARGUMENTS.has(code)) return null;
  let node: ts.Node = file;
  for (let inner: ts.Node | undefined = file; inner !== undefined; inner = ts.forEachChild(inner, (one) => one.getStart(file) <= start && start < one.end ? one : undefined)) node = inner;
  if (!ts.isIdentifier(node)) node = ts.findAncestor(node, ts.isCallExpression) ?? node;
  if (NAMES.has(code)) return ts.isIdentifier(node) ? unknownName(node.text, checker) : null;
  if (MEMBERS.has(code)) return ts.isIdentifier(node) && ts.isPropertyAccessExpression(node.parent) && node.parent.name === node ? unknownMember(node.parent, checker) : null;
  const call = ts.findAncestor(node, ts.isCallExpression);
  return call === undefined ? null : unknownArguments(call, checker);
}
