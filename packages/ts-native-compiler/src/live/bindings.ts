/**
 * What the top level of the open files declares, who reads it, and what of it has to run again when a file changes
 * (`documentation/reference/HOT_RELOAD.md`).
 *
 * A function is changed in its place. A variable keeps its value, which is the state of the program, while what gave it that value
 * is the same: its own text, out of the functions in it, and all that it reads at the start. Here is only the question of what is
 * the same: it must not know how a patch is made.
 */
import ts from "typescript";
import { isNamedDeclaration } from "../parser/enum.ts";
import { partsOf, typeText } from "./functions.ts";

/** Of a declaration of the top level: its file and its name there. */
export type BindingKey = string;
export const bindingKey = (file: string, name: string): BindingKey => `${file}\0${name}`;

export interface Part {
  readonly file: ts.SourceFile;
  readonly statement: ts.Node;
  readonly names: readonly ts.Identifier[];
  readonly kind: "function" | "variable" | "class" | "type" | "import" | "effect";
  readonly text: string;
  /** The text without the functions that are in it. For one given to a call the text stays: the call may have used it already. */
  readonly skeleton: string;
  /** What it reads when it runs, and what it and its functions read. */
  readonly atStart: ReadonlySet<BindingKey>;
  readonly reads: ReadonlySet<BindingKey>;
}

function kindOf(node: ts.Node): Part["kind"] {
  if (ts.isFunctionDeclaration(node)) return "function";
  if (ts.isVariableStatement(node)) return "variable";
  if (ts.isClassDeclaration(node) || ts.isEnumDeclaration(node)) return "class";
  if (ts.isInterfaceDeclaration(node) || ts.isTypeAliasDeclaration(node) || ts.isModuleDeclaration(node)) return "type";
  if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node) || ts.isImportEqualsDeclaration(node) || node.kind === ts.SyntaxKind.EmptyStatement) return "import";
  return "effect";
}

function namesIn(name: ts.BindingName): ts.Identifier[] {
  return ts.isIdentifier(name) ? [name] : name.elements.flatMap((one) => ts.isOmittedExpression(one) ? [] : namesIn(one.name));
}

function namesOf(node: ts.Node): ts.Identifier[] {
  if (ts.isVariableStatement(node)) return node.declarationList.declarations.flatMap((one) => namesIn(one.name));
  return isNamedDeclaration(node) && node.name !== undefined ? [node.name] : [];
}

/** The declaration of the top level of a module that an identifier is, whatever the imports in between. */
export function topLevelTarget(checker: ts.TypeChecker, node: ts.Identifier): { file: ts.SourceFile; name: ts.Identifier } | undefined {
  let symbol = ts.isShorthandPropertyAssignment(node.parent) && node.parent.name === node ? checker.getShorthandAssignmentValueSymbol(node.parent) : checker.getSymbolAtLocation(node);
  if (symbol !== undefined && (symbol.flags & ts.SymbolFlags.Alias) !== 0) symbol = checker.getAliasedSymbol(symbol);
  const declared = symbol?.valueDeclaration;
  if (declared === undefined) return undefined;
  let statement: ts.Node = declared;
  while (ts.isBindingElement(statement) || ts.isObjectBindingPattern(statement) || ts.isArrayBindingPattern(statement)) statement = statement.parent;
  if (ts.isVariableDeclaration(statement)) statement = statement.parent.parent;
  // What `import * as` names is a whole file.
  if (ts.isSourceFile(statement) || !ts.isSourceFile(statement.parent) || !(ts.isVariableStatement(statement) || isNamedDeclaration(statement))) return undefined;
  const name = ts.isVariableDeclaration(declared) || ts.isBindingElement(declared) || isNamedDeclaration(declared) ? declared.name : undefined;
  return name !== undefined && ts.isIdentifier(name) ? { file: statement.parent, name } : undefined;
}

/** Whether the value of a function is only kept there, and not given to a call, which may have run it. */
function isKept(node: ts.Node): boolean {
  for (let at = node.parent; at !== undefined; at = at.parent) {
    if (ts.isVariableDeclaration(at) || ts.isFunctionDeclaration(at)) return true;
    if (!(ts.isParenthesizedExpression(at) || ts.isAsExpression(at) || ts.isSatisfiesExpression(at) || ts.isObjectLiteralExpression(at) || ts.isArrayLiteralExpression(at) || ts.isPropertyAssignment(at))) return false;
  }
  return false;
}

export function readParts(file: ts.SourceFile, checker: ts.TypeChecker): Map<string, Part> {
  const parts = new Map<string, Part>();
  for (const [name, statement] of partsOf(file)) {
    const atStart = new Set<BindingKey>(), reads = new Set<BindingKey>(), kind = kindOf(statement), start = statement.getStart(file), text = statement.getText(file);
    let skeleton = "", from = 0;
    const visit = (node: ts.Node, inside: boolean): void => {
      const body = ts.isFunctionLike(node) && "body" in node && node.body !== undefined;
      if (body && !inside && kind === "variable" && isKept(node)) {
        skeleton += `${text.slice(from, node.getStart(file) - start)}\u0192`;
        from = node.end - start;
      }
      if (ts.isIdentifier(node)) {
        const target = topLevelTarget(checker, node);
        if (target !== undefined && target.name !== node) {
          const key = bindingKey(target.file.fileName, target.name.text);
          reads.add(key);
          if (!inside) atStart.add(key);
        }
      }
      ts.forEachChild(node, (child) => visit(child, inside || body));
    };
    if (kind !== "type" && kind !== "import") visit(statement, false);
    parts.set(name, { file, statement, names: namesOf(statement), kind, text, skeleton: skeleton + text.slice(from), atStart, reads });
  }
  return parts;
}

export interface FileChange {
  readonly before: ReadonlyMap<string, Part>;
  readonly now: ReadonlyMap<string, Part>;
  readonly checkerBefore: ts.TypeChecker;
  readonly checker: ts.TypeChecker;
}

/** What makes a change one that only a new start of the program takes, or nothing. */
export function needsStart(change: FileChange): string | undefined {
  const native = (parts: ReadonlyMap<string, Part>): string => [...parts.values()].flatMap(({ statement }) =>
    ts.isImportDeclaration(statement) && ts.isStringLiteral(statement.moduleSpecifier) && statement.moduleSpecifier.text.startsWith("native:") ? [statement.getText()] : []).join("\n");
  if (native(change.before) !== native(change.now)) return "what the file imports from the compiler changed";
  const named = (part: Part): string => part.names[0]?.text ?? (ts.isInterfaceDeclaration(part.statement) || ts.isTypeAliasDeclaration(part.statement) ? part.statement.name.text : "");
  // By text: a type has no place in the order of the file.
  const texts = (parts: ReadonlyMap<string, Part>, kind: Part["kind"]): Map<string, string> => new Map([...parts.values()].flatMap((part) => part.kind === kind ? [[part.text, named(part)] as const] : []));
  for (const kind of ["class", "type"] as const) {
    const before = texts(change.before, kind), now = texts(change.now, kind), names = new Set(before.values());
    for (const [text, name] of now) if (!before.has(text) && (kind === "class" || names.has(name))) return `the ${kind} ${name} changed: what the program holds was made with the old one`;
  }
  const before = texts(change.before, "effect");
  for (const text of texts(change.now, "effect").keys()) if (!before.has(text)) return `what the module does when it starts changed: ${text.split("\n")[0] ?? ""}`;
  return undefined;
}

/** The declarations whose value is of another type now: they are new ones, and what goes on with the old code goes on with the old value. */
export function renewed(change: FileChange): ts.Identifier[] {
  const found: ts.Identifier[] = [], old = new Map([...change.before.values()].flatMap((part) => part.names.map((name) => [name.text, { name, part }] as const)));
  for (const part of change.now.values()) for (const name of part.names) {
    const one = old.get(name.text);
    if (one === undefined || part.kind === "class") continue;
    if (one.part.kind !== part.kind || typeText(change.checkerBefore, one.name) !== typeText(change.checker, name)) found.push(name);
  }
  return found;
}

/** Whether a declaration does what it did: the same text, and what it reads is the same declarations, of the same types. */
export function isAsBefore(part: Part, old: Part | undefined, renewedKeys: ReadonlySet<BindingKey>): boolean {
  if (old === undefined || old.text !== part.text || old.reads.size !== part.reads.size) return false;
  return [...part.reads].every((key) => old.reads.has(key) && !renewedKeys.has(key)) && !part.names.some((name) => renewedKeys.has(bindingKey(part.file.fileName, name.text)));
}

/** The variables that get their value again. `parts` is every part of the open files; `before` gives what a part of a file that changed was. */
export function toRunAgain(parts: readonly Part[], before: (part: Part) => Part | undefined, isNew: (part: Part) => boolean, renewedKeys: ReadonlySet<BindingKey>): Set<Part> {
  const keysOf = (part: Part): BindingKey[] => part.names.map((name) => bindingKey(part.file.fileName, name.text));
  const touched = new Set<BindingKey>(), again = new Set<Part>();
  for (const part of parts) {
    const old = before(part);
    const again_ = part.kind === "variable" && (isNew(part) || (old !== undefined && old.skeleton !== part.skeleton) || keysOf(part).some((key) => renewedKeys.has(key)));
    if (again_) again.add(part);
    if (again_ || isNew(part) || (old !== undefined && old.text !== part.text)) for (const key of keysOf(part)) touched.add(key);
  }
  for (let grew = true; grew;) {
    grew = false;
    for (const part of parts) {
      const reads = [...part.reads].some((key) => touched.has(key));
      if (part.kind === "variable" && !again.has(part) && [...part.atStart].some((key) => touched.has(key))) { again.add(part); grew = true; }
      if (reads) for (const key of keysOf(part)) if (!touched.has(key)) { touched.add(key); grew = true; }
    }
  }
  return again;
}
