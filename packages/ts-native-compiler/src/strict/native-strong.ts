/**
 * TS Native Strong validator.
 *
 * Enforces a strict TypeScript subset with predictable object/layout semantics.
 */
import { staticPrivateThroughSubclass } from "./static-private.ts";
import { symbolKey, propertyKeyText } from "../parser/property-key.ts";
import ts from "typescript";
import { unprovenPart } from "./unproven-cast.ts";
import { isLiteralAccessor } from "../parser/literal-accessor.ts";
import { automaticJsxRuntime, readTsxRuntimeBindings, sourceFileContainsJsx } from "../pipeline/tsx.ts";
import { isLibErrorToString, isRawTemplate, ownPropertyQuestion } from "../parser/lower.ts";
import { unicodeStringProblem } from "../features/string/index.ts";
import { isObjectPrototypeValue } from "../features/globals/object-forms.ts";
import { typeIsString } from "../parser/string-iterable.ts";
import { typeIs } from "../parser/type-is.ts";
import { typeIsTypedArray } from "../parser/typed-array-type.ts";
import { unsupportedLibMember } from "./lib-members.ts";
import { keepsEntries, refusedEntry } from "./kept-entries.ts";
import { refusedBigInt, refusedErrorOptions, refusedLibraryForm, refusedLibraryValue } from "./library-forms.ts";
import { unsupportedLibraryValue } from "./library-values.ts";
import { refusedIntl } from "../features/intl/calls.ts";
import { citedLocales } from "../features/intl/locales.ts";
import { matchReaderAt, memberOf } from "../features/regexp/match-members.ts";
import { isOpenType, missingReader, namesJsonReader, readsAnything, readsNothing } from "../features/json/reader.ts";
import { unknownProcessEvent } from "./process-events.ts";
import { unfaithfulSyntax } from "./unfaithful-syntax.ts";
import { unsupportedSyntax } from "./unsupported-syntax.ts";
import type { Count } from "../progress.ts";

/** A member the lowering takes whole with what is around it: `String.raw` before a template, `Object.prototype` where it is compared, and the ones of `Object.prototype.hasOwnProperty.call(o, key)`. */
function isWrittenInPlace(node: ts.PropertyAccessExpression, checker: ts.TypeChecker): boolean {
  if (isObjectPrototypeValue(node, checker)) return true;
  if (ts.isTaggedTemplateExpression(node.parent)) return node.parent.tag === node && isRawTemplate(node.parent, checker);
  let call: ts.Node = node;
  while (ts.isPropertyAccessExpression(call.parent) && call.parent.expression === call) call = call.parent;
  return call !== node && ts.isCallExpression(call.parent) && call.parent.expression === call && ownPropertyQuestion(call.parent, checker) !== null &&
    ts.isPropertyAccessExpression(call) && call.name.text === "call";
}

export interface StrictViolation {
  message: string;
  file: string;
  line: number;
  column: number;
}

interface AssignabilityChecker extends ts.TypeChecker {
  isTypeAssignableTo?(source: ts.Type, target: ts.Type): boolean;
}

function getLoc(node: ts.Node): { file: string; line: number; column: number } {
  const sf = node.getSourceFile();
  const { line, character } = sf.getLineAndCharacterOfPosition(node.getStart(sf));
  return {
    file: sf.fileName,
    line: line + 1,
    column: character + 1,
  };
}

function formatViolation(v: StrictViolation): string {
  return `[strict] ${v.message} at ${v.file}:${v.line}:${v.column}`;
}

function isLiteralKeyExpression(expr: ts.Expression): boolean {
  return ts.isStringLiteralLike(expr) || ts.isNumericLiteral(expr);
}

function getLiteralUnionKeys(
  checker: ts.TypeChecker,
  expr: ts.Expression,
): string[] | null {
  const t = checker.getTypeAtLocation(expr);
  if (t.isUnion()) {
    const keys: string[] = [];
    for (const part of t.types) {
      if ((part.flags & ts.TypeFlags.StringLiteral) !== 0) {
        const lit = part as ts.StringLiteralType;
        keys.push(lit.value);
        continue;
      }
      if ((part.flags & ts.TypeFlags.NumberLiteral) !== 0) {
        const lit = part as ts.NumberLiteralType;
        keys.push(String(lit.value));
        continue;
      }
      return null;
    }
    return keys.length > 0 ? keys : null;
  }
  if ((t.flags & ts.TypeFlags.StringLiteral) !== 0) {
    return [(t as ts.StringLiteralType).value];
  }
  if ((t.flags & ts.TypeFlags.NumberLiteral) !== 0) {
    return [String((t as ts.NumberLiteralType).value)];
  }
  return null;
}

function isArrayLikeType(checker: ts.TypeChecker, t: ts.Type): boolean {
  return typeIs(t, (part) => checker.isArrayType(part) || checker.isTupleType(part));
}

/**
 * A typed array (Uint8Array, Buffer, ...): a closed numeric index whose element
 * type is fixed, read and written by number like an array.
 */
function isTypedArrayLikeType(checker: ts.TypeChecker, t: ts.Type): boolean {
  const apparent = checker.getApparentType(t);
  return checker.getIndexInfoOfType(apparent, ts.IndexKind.Number) !== undefined &&
    checker.getPropertyOfType(apparent, "BYTES_PER_ELEMENT") !== undefined;
}

/** `v[0]` of a `string | string[]` or a `number[] | Uint8Array`: text and typed arrays keep their elements each in its own way, so the read of one is not the read of the other. */
function indexesMixedKinds(checker: ts.TypeChecker, t: ts.Type): boolean {
  const whole = checker.getNonNullableType(checker.getBaseConstraintOfType(t) ?? t);
  if (!whole.isUnion()) return false;
  const typed = whole.types.filter((part) => typeIsTypedArray(part, checker, 0)).length;
  return typed > 0 && typed < whole.types.length || whole.types.some(typeIsString);
}

function isNumberLikeType(t: ts.Type): boolean {
  if ((t.flags & ts.TypeFlags.NumberLike) !== 0) return true;
  if (!t.isUnion()) return false;
  return t.types.every((part) => (part.flags & ts.TypeFlags.NumberLike) !== 0);
}

function symbolIsOptional(symbol: ts.Symbol): boolean {
  if ((symbol.getFlags() & ts.SymbolFlags.Optional) !== 0) return true;
  const decls = symbol.getDeclarations() ?? [];
  for (const decl of decls) {
    if (
      (ts.isPropertySignature(decl) || ts.isPropertyDeclaration(decl) || ts.isParameter(decl)) &&
      !!decl.questionToken
    ) {
      return true;
    }
  }
  return false;
}

function getPropertySymbol(
  checker: ts.TypeChecker,
  objectExpr: ts.Expression,
  propertyName: string,
): ts.Symbol | undefined {
  const objType = checker.getTypeAtLocation(objectExpr);
  const apparent = checker.getApparentType(objType);
  return checker.getPropertyOfType(apparent, propertyName);
}

function isAssignable(
  checker: ts.TypeChecker,
  source: ts.Type,
  target: ts.Type,
): boolean {
  const typed = checker as AssignabilityChecker;
  if (typeof typed.isTypeAssignableTo === "function") {
    return typed.isTypeAssignableTo(source, target);
  }
  // Conservative fallback for API versions without isTypeAssignableTo.
  return checker.typeToString(source) === checker.typeToString(target);
}

function hasAssignmentRelation(
  checker: ts.TypeChecker,
  source: ts.Type,
  target: ts.Type,
): boolean {
  if (isAssignable(checker, source, target)) return true;
  if (isAssignable(checker, target, source)) return true;
  if (source.isUnion()) {
    return source.types.some((part) => hasAssignmentRelation(checker, part, target));
  }
  if (target.isUnion()) {
    return target.types.some((part) => hasAssignmentRelation(checker, source, part));
  }
  return false;
}

function typeIsAny(t: ts.Type): boolean {
  return (t.flags & ts.TypeFlags.Any) !== 0;
}

function typeIsUnknown(t: ts.Type): boolean {
  return (t.flags & ts.TypeFlags.Unknown) !== 0;
}

/** The `any` or `unknown` written in the type, at any depth: `unknown`, or `unknown` em `{ a: unknown }`. */
function openPartOf(node: ts.TypeNode): string | null {
  const find = (inner: ts.Node): ts.Node | undefined =>
    inner.kind === ts.SyntaxKind.AnyKeyword || inner.kind === ts.SyntaxKind.UnknownKeyword ? inner : ts.forEachChild(inner, find);
  const open = find(node);
  if (open === undefined) return null;
  return `\`${open.getText()}\`${open === node ? "" : ` em \`${node.getText().replace(/\s+/g, " ")}\``}`;
}

function moduleSpecifierFromImportSpecifier(
  node: ts.ImportSpecifier,
): string | null {
  const importDecl = node.parent.parent.parent;
  if (!ts.isImportDeclaration(importDecl)) return null;
  if (!ts.isStringLiteral(importDecl.moduleSpecifier)) return null;
  return importDecl.moduleSpecifier.text;
}

function symbolDeclaresNativeImport(
  symbol: ts.Symbol | undefined,
  moduleSpecifierText: string,
  exportedName: string,
): boolean {
  if (!symbol) return false;
  for (const decl of symbol.getDeclarations() ?? []) {
    if (!ts.isImportSpecifier(decl)) continue;
    const moduleSpecifier = moduleSpecifierFromImportSpecifier(decl);
    if (moduleSpecifier !== moduleSpecifierText) continue;
    const imported = decl.propertyName?.text ?? decl.name.text;
    if (imported === exportedName) return true;
  }
  return false;
}

function symbolRefersToNativeImport(
  checker: ts.TypeChecker,
  symbol: ts.Symbol | undefined,
  moduleSpecifierText: string,
  exportedName: string,
): boolean {
  if (!symbol) return false;
  const candidates: ts.Symbol[] = [symbol];
  if ((symbol.flags & ts.SymbolFlags.Alias) !== 0) {
    try {
      candidates.push(checker.getAliasedSymbol(symbol));
    } catch {
      // ignore alias resolution failures
    }
  }
  for (const candidate of candidates) {
    if (symbolDeclaresNativeImport(candidate, moduleSpecifierText, exportedName)) {
      return true;
    }
    for (const decl of candidate.getDeclarations() ?? []) {
      let current: ts.Node | undefined = decl;
      while (current) {
        if (ts.isModuleDeclaration(current) && ts.isStringLiteral(current.name)) {
          if (current.name.text === moduleSpecifierText) return true;
        }
        current = current.parent;
      }
    }
  }
  return false;
}

/** The global of the standard library with this name, not something of the program that is called the same. */
function isLibraryGlobal(checker: ts.TypeChecker, name: ts.Identifier, global: string): boolean {
  if (name.text !== global) return false;
  const declaration = checker.getSymbolAtLocation(name)?.declarations?.[0];
  return declaration === undefined || declaration.getSourceFile().hasNoDefaultLib;
}

function symbolRefersToNativeMap(
  checker: ts.TypeChecker,
  symbol: ts.Symbol | undefined,
): boolean {
  return symbolRefersToNativeImport(checker, symbol, "native:map", "Map");
}

function symbolRefersToNativeSet(
  checker: ts.TypeChecker,
  symbol: ts.Symbol | undefined,
): boolean {
  return symbolRefersToNativeImport(checker, symbol, "native:set", "Set");
}

function symbolRefersToNativeDate(
  checker: ts.TypeChecker,
  symbol: ts.Symbol | undefined,
): boolean {
  return symbolRefersToNativeImport(checker, symbol, "native:date", "Date");
}

function symbolRefersToNativeJson(
  checker: ts.TypeChecker,
  symbol: ts.Symbol | undefined,
): boolean {
  return symbolRefersToNativeImport(checker, symbol, "native:json", "JSON");
}

/** An `await` or a `yield` in `node` that belongs to the enclosing function, not to a nested one. */
function stopsOutsideNestedFunctions(node: ts.Node): boolean {
  if (ts.isAwaitExpression(node) || ts.isYieldExpression(node)) return true;
  if (ts.isFunctionLike(node)) return false;
  return ts.forEachChild(node, (child) => stopsOutsideNestedFunctions(child) || undefined) ?? false;
}

function typeSymbolMatchesCollection(
  checker: ts.TypeChecker,
  type: ts.Type,
  moduleSpecifierText: string,
  exportedName: string,
): boolean {
  const symbol = type.getSymbol();
  if (symbolRefersToNativeImport(checker, symbol, moduleSpecifierText, exportedName)) {
    return true;
  }
  return symbol?.getName() === exportedName;
}

/**
 * What native:json reads (`JSON.parse<T>`) and writes (`JSON.stringify`). Writing
 * looks at the value while the program runs, so there `unknown`, open keys, a date and an object with `toJSON` are fine.
 */
function isJsonCompatibleType(
  checker: ts.TypeChecker,
  type: ts.Type,
  use: "read" | "write",
  seen: Set<ts.Type> = new Set(),
): boolean {
  if (seen.has(type)) return true;
  seen.add(type);

  if (typeIsAny(type)) return false;
  if (typeIsUnknown(type)) return use === "write";
  if ((type.flags & ts.TypeFlags.Never) !== 0) return true;
  if ((type.flags & ts.TypeFlags.Null) !== 0) return true;
  if ((type.flags & ts.TypeFlags.Undefined) !== 0) return true;
  if ((type.flags & ts.TypeFlags.BooleanLike) !== 0) return true;
  if ((type.flags & ts.TypeFlags.StringLike) !== 0) return true;
  if ((type.flags & ts.TypeFlags.NumberLike) !== 0) return true;
  if ((type.flags & (ts.TypeFlags.BigIntLike | ts.TypeFlags.ESSymbolLike)) !== 0) {
    return false;
  }

  if (type.isUnionOrIntersection()) {
    return type.types.every((part) => isJsonCompatibleType(checker, part, use, seen));
  }

  if (typeSymbolMatchesCollection(checker, type, "native:map", "Map")) return false;
  if (typeSymbolMatchesCollection(checker, type, "native:set", "Set")) return false;
  if (typeSymbolMatchesCollection(checker, type, "native:date", "Date")) return use === "write";

  if (checker.isArrayType(type) || checker.isTupleType(type)) {
    const typeArgs = checker.getTypeArguments(type as ts.TypeReference);
    if (typeArgs.length === 0) return true;
    return typeArgs.every((part) => isJsonCompatibleType(checker, part, use, seen));
  }

  if (type.getCallSignatures().length > 0) return false;
  if (type.getConstructSignatures().length > 0) return false;

  const ownForm = use === "write" ? type.getProperty("toJSON") : undefined;
  if (ownForm !== undefined) return checker.getTypeOfSymbol(ownForm).getCallSignatures().every((one) => isJsonCompatibleType(checker, one.getReturnType(), use, seen));

  const open = checker.getIndexTypeOfType(type, ts.IndexKind.String) ?? checker.getIndexTypeOfType(type, ts.IndexKind.Number);
  const props = type.getProperties();
  // Read, a `Record<string, X>` is data to walk (Object.entries); its keys stay closed to `record[key]`.
  if (open && use === "read") return props.length === 0 && checker.getIndexTypeOfType(type, ts.IndexKind.String) !== undefined && isJsonCompatibleType(checker, open, use, seen);
  if (open) return isJsonCompatibleType(checker, open, use, seen) && props.every((prop) => isJsonCompatibleType(checker, checker.getTypeOfSymbol(prop), use, seen));
  if (props.length === 0) {
    return (type.flags & ts.TypeFlags.Object) === 0;
  }

  for (const prop of props) {
    const decl = prop.getDeclarations()?.[0];
    if (!decl) continue;
    const propType = checker.getTypeOfSymbolAtLocation(prop, decl);
    if (!isJsonCompatibleType(checker, propType, use, seen)) return false;
  }
  return true;
}

function collectJsonStringifyCandidateTypes(
  checker: ts.TypeChecker,
  expr: ts.Expression,
): ts.Type[] {
  const candidates: ts.Type[] = [];
  const seen = new Set<ts.Type>();
  const add = (type: ts.Type | undefined): void => {
    if (!type || seen.has(type)) return;
    seen.add(type);
    candidates.push(type);
  };

  const direct = checker.getTypeAtLocation(expr);
  add(direct);
  add(checker.getApparentType(direct));

  if (!ts.isIdentifier(expr)) return candidates;
  const symbol = checker.getSymbolAtLocation(expr);
  if (!symbol) return candidates;
  const target =
    symbol.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(symbol) : symbol;
  for (const decl of target.getDeclarations() ?? []) {
    if (!ts.isVariableDeclaration(decl) || !decl.initializer) continue;
    const list = ts.isVariableDeclarationList(decl.parent) ? decl.parent : null;
    const isConst = !!list && (list.flags & ts.NodeFlags.Const) !== 0;
    if (!isConst) continue;
    if (
      !ts.isObjectLiteralExpression(decl.initializer) &&
      !ts.isArrayLiteralExpression(decl.initializer)
    ) {
      continue;
    }
    const initializerType = checker.getTypeAtLocation(decl.initializer);
    add(initializerType);
    add(checker.getApparentType(initializerType));
  }
  return candidates;
}

function isOpenIndexedType(checker: ts.TypeChecker, type: ts.Type): boolean {
  return Boolean(
    checker.getIndexTypeOfType(type, ts.IndexKind.String) ||
      checker.getIndexTypeOfType(type, ts.IndexKind.Number),
  );
}

function readStaticKeysFromElementAccess(
  checker: ts.TypeChecker,
  arg: ts.Expression,
): string[] | null {
  if (ts.isStringLiteralLike(arg)) return [arg.text];
  if (ts.isNumericLiteral(arg)) return [String(Number(arg.text))];
  return getLiteralUnionKeys(checker, arg);
}

function isAssignmentOperatorToken(kind: ts.SyntaxKind): boolean {
  return (
    kind === ts.SyntaxKind.EqualsToken ||
    kind === ts.SyntaxKind.PlusEqualsToken ||
    kind === ts.SyntaxKind.MinusEqualsToken ||
    kind === ts.SyntaxKind.AsteriskEqualsToken ||
    kind === ts.SyntaxKind.SlashEqualsToken ||
    kind === ts.SyntaxKind.PercentEqualsToken ||
    kind === ts.SyntaxKind.AsteriskAsteriskEqualsToken ||
    kind === ts.SyntaxKind.BarEqualsToken ||
    kind === ts.SyntaxKind.AmpersandEqualsToken ||
    kind === ts.SyntaxKind.CaretEqualsToken ||
    kind === ts.SyntaxKind.LessThanLessThanEqualsToken ||
    kind === ts.SyntaxKind.GreaterThanGreaterThanEqualsToken ||
    kind === ts.SyntaxKind.GreaterThanGreaterThanGreaterThanEqualsToken ||
    kind === ts.SyntaxKind.BarBarEqualsToken ||
    kind === ts.SyntaxKind.AmpersandAmpersandEqualsToken ||
    kind === ts.SyntaxKind.QuestionQuestionEqualsToken
  );
}

type ClassLikeNode = ts.ClassDeclaration | ts.ClassExpression;

function getClassNameForMessage(node: ClassLikeNode): string {
  return node.name?.text ?? "<anonymous>";
}

function isClassLikeNode(node: ts.Node | undefined): node is ClassLikeNode {
  return !!node && (ts.isClassDeclaration(node) || ts.isClassExpression(node));
}

function getDecoratorsSafe(node: ts.Node): readonly ts.Decorator[] {
  if (!ts.canHaveDecorators(node)) return [];
  return ts.getDecorators(node) ?? [];
}

function symbolRefersToNativeJni(
  checker: ts.TypeChecker,
  symbol: ts.Symbol | undefined,
): boolean {
  return symbolRefersToNativeImport(checker, symbol, "native:jni", "jni");
}

function isAllowedNativeJniDecorator(
  checker: ts.TypeChecker,
  decorator: ts.Decorator,
  expectedMember: "class" | "method",
): boolean {
  const expr = decorator.expression;
  if (!ts.isCallExpression(expr)) return false;
  if (!ts.isPropertyAccessExpression(expr.expression)) return false;
  if (expr.expression.name.text !== expectedMember) return false;
  const symbol = checker.getSymbolAtLocation(expr.expression.expression);
  return symbolRefersToNativeJni(checker, symbol);
}

function getMemberVisibility(symbol: ts.Symbol): "private" | "protected" | null {
  for (const decl of symbol.getDeclarations() ?? []) {
    const mods = ts.canHaveModifiers(decl) ? ts.getModifiers(decl) : undefined;
    if (mods?.some((m) => m.kind === ts.SyntaxKind.PrivateKeyword)) return "private";
    if (mods?.some((m) => m.kind === ts.SyntaxKind.ProtectedKeyword)) return "protected";
  }
  return null;
}

function getDeclaringClassNode(symbol: ts.Symbol): ClassLikeNode | null {
  for (const decl of symbol.getDeclarations() ?? []) {
    let current: ts.Node | undefined = decl.parent;
    while (current) {
      if (isClassLikeNode(current)) return current;
      current = current.parent;
    }
  }
  return null;
}

function getClassSymbol(
  checker: ts.TypeChecker,
  classNode: ClassLikeNode | null | undefined,
): ts.Symbol | undefined {
  if (!classNode) return undefined;
  return checker.getSymbolAtLocation(classNode.name ?? classNode);
}

function classExtendsFrom(
  checker: ts.TypeChecker,
  candidate: ClassLikeNode | null | undefined,
  base: ClassLikeNode | null | undefined,
): boolean {
  const candidateSymbol = getClassSymbol(checker, candidate);
  const baseSymbol = getClassSymbol(checker, base);
  if (!candidateSymbol || !baseSymbol) return false;
  if (candidateSymbol === baseSymbol) return true;
  const candidateType = checker.getTypeAtLocation(candidate!);
  const queue = [...(checker.getBaseTypes(candidateType as ts.InterfaceType) ?? [])];
  while (queue.length > 0) {
    const current = queue.shift()!;
    const currentSymbol = current.getSymbol();
    if (currentSymbol === baseSymbol) return true;
    queue.push(...(checker.getBaseTypes(current as ts.InterfaceType) ?? []));
  }
  return false;
}

function isKnownClassValue(
  checker: ts.TypeChecker,
  expr: ts.Expression,
): boolean {
  const type = checker.getTypeAtLocation(expr);
  if (type.getConstructSignatures().length === 0) return false;
  if (type.getCallSignatures().length > 0) return false;
  // `typeof C` is the class's own type: it covers a class reached through a member typed `{ Agent: typeof Agent }`
  // (`https.Agent()`), whose property declaration is not a class. A bare construct signature (`new () => T`) is not.
  if (((type.getSymbol()?.flags ?? 0) & ts.SymbolFlags.Class) !== 0) return true;
  const symbol = checker.getSymbolAtLocation(expr);
  if (!symbol) return false;
  const target =
    symbol.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(symbol) : symbol;
  if ((target.flags & ts.SymbolFlags.Class) !== 0) return true;
  return (target.getDeclarations() ?? []).some((decl) => {
    if (ts.isClassDeclaration(decl) || ts.isClassExpression(decl)) return true;
    return (
      ts.isVariableDeclaration(decl) &&
      !!decl.initializer &&
      ts.isClassExpression(decl.initializer)
    );
  });
}

function classHasExtendsClause(node: ClassLikeNode): boolean {
  return (
    node.heritageClauses?.some(
      (clause) => clause.token === ts.SyntaxKind.ExtendsKeyword && clause.types.length > 0,
    ) ?? false
  );
}

/** What to write in place of the old members of a string. */
const STRING_INSTEAD: ReadonlyMap<string, string> = new Map([["substr", "slice"], ["trimLeft", "trimStart"], ["trimRight", "trimEnd"]]);

export function collectTsNativeStrongDiagnostics(params: Parameters<typeof collectTsNativeStrongViolations>[0]): string[] {
  return [...new Set(collectTsNativeStrongViolations(params).map(formatViolation))];
}

/** The same, each one with its place apart from its text. */
export function collectTsNativeStrongViolations(params: {
  program: ts.Program;
  sources: readonly ts.SourceFile[];
  /** Every file of the program, when `sources` is only the ones to look at. */
  all?: readonly ts.SourceFile[];
  count?: Count;
}): StrictViolation[] {
  const checker = params.program.getTypeChecker();
  const jsonReaders = namesJsonReader(params.all ?? params.sources);
  const violations: StrictViolation[] = [];
  // Of the whole program, before the first call without a language is looked at.
  citedLocales(params.program);
  const supportedNativeStringMembers = new Set([
    "codePointAt",
    "concat",
    "isWellFormed",
    // toString()/valueOf() of a string is the string itself (the lowering drops the call).
    "toString",
    "valueOf",
    "length",
    "byteLength",
    "charCodeAt",
    "byteAt",
    "byteSlice",
    "byteIndexOf",
    "byteLastIndexOf",
    "charAt",
    "slice",
    "substring",
    "indexOf",
    "lastIndexOf",
    "startsWith",
    "endsWith",
    "includes",
    "toLowerCase",
    "toUpperCase",
    "toLocaleLowerCase",
    "toLocaleUpperCase",
    "trim",
    "trimStart",
    "trimEnd",
    "split",
    "repeat",
    "padStart",
    "padEnd",
    "replace",
    "replaceAll",
    "at",
    "normalize",
    "localeCompare",
    // With a RegExp (or a pattern string): the regexp runtime (parser/lower.ts lowerRegExpStringCall).
    "match",
    "matchAll",
    "search",
  ]);
  const publicStringHelpers = new Set(["stringLength", "stringCharCodeAt", "stringSlice", "stringFromCharCode", "stringFromByte"]);
  const hasPublicStringImports = (bindings: ts.NamedImports): boolean =>
    bindings.elements.every((element) => publicStringHelpers.has((element.propertyName ?? element.name).text));
  const programHasNativeStringImport = (params.all ?? params.sources).some((source) => {
    if (source.isDeclarationFile) return false;
    let found = false;
    ts.forEachChild(source, (node) => {
      if (found || !ts.isImportDeclaration(node)) return;
      if (
        !ts.isStringLiteral(node.moduleSpecifier) ||
        node.moduleSpecifier.text !== "native:string"
      ) {
        return;
      }
      const clause = node.importClause;
      if (!clause) {
        found = true;
        return;
      }
      if (clause.isTypeOnly || clause.name) return;
      const bindings = clause.namedBindings;
      if (bindings && (!ts.isNamedImports(bindings) || !hasPublicStringImports(bindings))) {
        return;
      }
      if (bindings && ts.isNamedImports(bindings) && bindings.elements.length > 0 &&
        bindings.elements.every((element) => element.isTypeOnly)) return;
      found = true;
    });
    return found;
  });

  const push = (node: ts.Node, message: string): void => {
    const loc = getLoc(node);
    violations.push({
      message,
      file: loc.file,
      line: loc.line,
      column: loc.column,
    });
  };

  const validateTsxSource = (source: ts.SourceFile): void => {
    if (!source.fileName.endsWith(".tsx")) return;
    if (!sourceFileContainsJsx(source)) return;

    const runtimeBindings = readTsxRuntimeBindings(source);
    for (const error of runtimeBindings.errors) {
      push(source, error);
    }
    if (!automaticJsxRuntime(source) && (!runtimeBindings.jsxLocalName || !runtimeBindings.fragmentLocalName)) {
      push(
        source,
        'arquivo TSX com JSX sem runtime: diga "jsxImportSource" no tsconfig.json do projeto ou importe { jsx, jsxs, Fragment } do runtime JSX',
      );
    }
  };

  const validateDeleteOperand = (expr: ts.Expression): void => {
    if (ts.isAccessExpression(expr) && keepsEntries(expr.expression, checker)) return;
    if (ts.isPropertyAccessExpression(expr)) {
      const prop = expr.name.text;
      const symbol = getPropertySymbol(checker, expr.expression, prop);
      if (!symbol) {
        push(expr, `delete em propriedade não declarada "${prop}" é proibido; para chaves que entram e saem use \`Map\` e \`mapa.delete(chave)\``);
        return;
      }
      if (!symbolIsOptional(symbol)) {
        push(expr, `delete só é permitido em campo opcional: "${prop}"`);
      }
      return;
    }

    if (ts.isElementAccessExpression(expr) && expr.argumentExpression) {
      const arg = expr.argumentExpression;
      if (!isLiteralKeyExpression(arg)) {
        push(
          expr,
          "delete em acesso dinâmico é proibido; use campo opcional com chave estática",
        );
        return;
      }
      const prop = ts.isStringLiteralLike(arg) ? arg.text : String(Number(arg.text));
      const symbol = getPropertySymbol(checker, expr.expression, prop);
      if (!symbol) {
        push(expr, `delete em propriedade não declarada "${prop}" é proibido; para chaves que entram e saem use \`Map\` e \`mapa.delete(chave)\``);
        return;
      }
      if (!symbolIsOptional(symbol)) {
        push(expr, `delete só é permitido em campo opcional: "${prop}"`);
      }
      return;
    }

    push(expr, "delete só é permitido em acesso a propriedade (obj.prop ou obj['prop'])");
  };

  const validateAssertCast = (
    node: ts.AsExpression | ts.TypeAssertionExpression,
  ): void => {
    const sourceType = checker.getTypeAtLocation(node.expression);
    const targetType = checker.getTypeFromTypeNode(node.type);
    if (typeIsAny(sourceType) || typeIsAny(targetType)) {
      push(
        node,
        "type assertion inseguro para/desde `any` é proibido no modo TS Native Strong; escreva o tipo de onde o valor vem",
      );
      return;
    }
    if (typeIsUnknown(sourceType) || typeIsUnknown(targetType)) {
      push(
        node,
        "type assertion para/desde `unknown` é proibido no modo TS Native Strong; estreite o valor com `typeof`, `instanceof` ou `in`, ou leia o JSON já com o tipo: `JSON.parse<T>(texto)`",
      );
      return;
    }
    const unproven = ts.isConstTypeReference(node.type) ? null : unprovenPart(sourceType, targetType, checker);
    if (unproven !== null) {
      push(
        node,
        `conversão de \`${checker.typeToString(unproven)}\` para \`${checker.typeToString(targetType)}\` sem prova é proibida no modo TS Native Strong; ` +
          "guarde o valor já com o tipo dele (uma `interface`, uma união ou um tipo genérico), ou estreite antes de ler com `in`, `instanceof` ou `typeof`",
      );
      return;
    }
    if (!hasAssignmentRelation(checker, sourceType, targetType)) {
      push(
        node,
        "type assertion inseguro sem relação de assignability entre origem e destino",
      );
    }
  };

  const validateTypedPropertyWrite = (target: ts.Expression): void => {
    if (ts.isAccessExpression(target) && keepsEntries(target.expression, checker)) return;
    if ((ts.isPropertyAccessExpression(target) || ts.isElementAccessExpression(target)) && matchReaderAt(target, checker) !== null) {
      push(target, `"index", "indices" e "groups" do resultado de uma RegExp só podem ser lidos no modo TS Native Strong; copie para uma variável`);
      return;
    }
    if (ts.isPropertyAccessExpression(target)) {
      // `value.#x` that no class around declares is already an error of the type checker.
      if (ts.isPrivateIdentifier(target.name)) return;
      const objType = checker.getApparentType(checker.getTypeAtLocation(target.expression));
      if (isArrayLikeType(checker, objType) || isOpenIndexedType(checker, objType)) {
        return;
      }
      const prop = target.name.text;
      const symbol = checker.getPropertyOfType(objType, prop);
      // A name that was not found has no type to declare it: the type checker says so.
      if (!symbol && (objType.flags & ts.TypeFlags.Any) === 0) {
        push(target, `escrita em propriedade não declarada "${prop}" é proibida; declare-a no tipo (\`${prop}?: tipo\`), ou use \`Map\` para chaves que o programa cria`);
      }
      return;
    }

    if (ts.isElementAccessExpression(target) && target.argumentExpression) {
      const keys = readStaticKeysFromElementAccess(checker, target.argumentExpression);
      if (!keys) return;
      const objType = checker.getApparentType(checker.getTypeAtLocation(target.expression));
      if (isArrayLikeType(checker, objType) || isOpenIndexedType(checker, objType)) {
        return;
      }
      for (const key of keys) {
        const symbol = checker.getPropertyOfType(objType, key);
        if (!symbol) {
          push(target, `escrita em propriedade não declarada "${key}" é proibida; declare-a no tipo (\`${key}?: tipo\`), ou use \`Map\` para chaves que o programa cria`);
        }
      }
    }
  };

  const refuseOpen = (node: ts.Node, contextLabel: string, letter: string, type: ts.TypeNode): void => {
    const open = openPartOf(type);
    if (open !== null) push(node, `${contextLabel} não permite ${letter} com ${open}; escreva o tipo do que ele guarda: uma união (\`string | number\`), uma \`interface\` ou um tipo genérico`);
  };

  const validateMapTypeArguments = (
    node: ts.Node,
    typeArguments: readonly ts.TypeNode[] | undefined,
    contextLabel: string,
  ): void => {
    if (!typeArguments || typeArguments.length !== 2) {
      push(node, `${contextLabel} exige type arguments explícitos Map<K, V>`);
      return;
    }
    const [keyType, valueType] = typeArguments;
    refuseOpen(node, contextLabel, "K", keyType!);
    refuseOpen(node, contextLabel, "V", valueType!);
  };

  const validateSetTypeArguments = (
    node: ts.Node,
    typeArguments: readonly ts.TypeNode[] | undefined,
    contextLabel: string,
  ): void => {
    if (!typeArguments || typeArguments.length !== 1) {
      push(node, `${contextLabel} exige type arguments explícitos Set<T>`);
      return;
    }
    const [valueType] = typeArguments;
    refuseOpen(node, contextLabel, "T", valueType!);
  };

  const validateConstructorThisBeforeSuper = (
    ctor: ts.ConstructorDeclaration,
    ownerClass: ClassLikeNode,
  ): void => {
    if (!classHasExtendsClause(ownerClass) || !ctor.body) return;
    let sawSuper = false;
    const scan = (node: ts.Node): void => {
      if (ts.isFunctionLike(node) && node !== ctor) return;
      if (isClassLikeNode(node) && node !== ownerClass) return;
      if (
        ts.isCallExpression(node) &&
        node.expression.kind === ts.SyntaxKind.SuperKeyword
      ) {
        node.arguments.forEach(scan);
        sawSuper = true;
        return;
      }
      if (node.kind === ts.SyntaxKind.ThisKeyword && !sawSuper) {
        push(
          node,
          "constructor de classe derivada exige `super(...)` antes do primeiro uso de `this`; passe a chamada para o começo do constructor",
        );
      }
      ts.forEachChild(node, scan);
    };
    scan(ctor.body);
  };

  const validateClassSubset = (node: ClassLikeNode): void => {
    for (const decorator of getDecoratorsSafe(node)) {
      if (!isAllowedNativeJniDecorator(checker, decorator, "class")) {
        push(
          decorator,
          "decorators fora de native:jni ainda não são suportados no modo TS Native Strong; escreva uma função que receba o valor e chame-a",
        );
      }
    }
    for (const member of node.members) {
      if (
        ts.isPropertyDeclaration(member) ||
        ts.isMethodDeclaration(member) ||
        ts.isConstructorDeclaration(member) ||
        ts.isGetAccessorDeclaration(member) ||
        ts.isSetAccessorDeclaration(member)
      ) {
        if (member.name && propertyKeyText(member.name, checker) === null && !ts.isPrivateIdentifier(member.name)) {
          push(
            member.name,
            "nome de membro calculado em classe só com uma constante no modo TS Native Strong",
          );
        }
      }
      for (const decorator of getDecoratorsSafe(member)) {
        const allowed =
          ts.isMethodDeclaration(member) &&
          isAllowedNativeJniDecorator(checker, decorator, "method");
        if (!allowed) {
          push(
            decorator,
            "decorators fora de native:jni ainda não são suportados no modo TS Native Strong; escreva uma função que receba o valor e chame-a",
          );
        }
      }
      if (ts.isConstructorDeclaration(member)) {
        validateConstructorThisBeforeSuper(member, node);
      }
    }
  };

  const validateClassMemberAccess = (
    node: ts.PropertyAccessExpression | ts.ElementAccessExpression,
    currentClass: ClassLikeNode | null,
  ): void => {
    let symbol: ts.Symbol | undefined;
    let propName: string | null = null;
    if (ts.isPropertyAccessExpression(node)) {
      propName = node.name.text;
      symbol = getPropertySymbol(checker, node.expression, propName);
    } else if (node.argumentExpression) {
      const keys = readStaticKeysFromElementAccess(checker, node.argumentExpression);
      if (!keys || keys.length !== 1) return;
      propName = keys[0]!;
      symbol = getPropertySymbol(checker, node.expression, propName);
    }
    if (!symbol || !propName) return;
    const visibility = getMemberVisibility(symbol);
    if (!visibility) return;
    const declaringClass = getDeclaringClassNode(symbol);
    const declaringName = declaringClass ? getClassNameForMessage(declaringClass) : "<unknown>";
    if (visibility === "private") {
      const ok =
        !!currentClass &&
        getClassSymbol(checker, currentClass) === getClassSymbol(checker, declaringClass);
      if (!ok) {
        push(
          node,
          `private member "${propName}" de ${declaringName} só é acessível dentro de classe ${declaringName}`,
        );
      }
      return;
    }
    const ok = !!currentClass && classExtendsFrom(checker, currentClass, declaringClass);
    if (!ok) {
      push(
        node,
        `protected member "${propName}" de ${declaringName} só é acessível dentro de classe ${declaringName} ou subclasses`,
      );
    }
  };

  const visit = (node: ts.Node, currentClass: ClassLikeNode | null = null): void => {
    const entry = refusedEntry(node, checker);
    if (entry !== null) {
      push(node, entry);
      return;
    }
    if (isClassLikeNode(node)) {
      validateClassSubset(node);
      ts.forEachChild(node, (child) => visit(child, node));
      return;
    }

    const unfaithful = unfaithfulSyntax(node, checker) ?? unsupportedSyntax(node, checker) ?? unknownProcessEvent(node, params.program, checker);
    if (unfaithful !== null) push(node, unfaithful);

    if (node.kind === ts.SyntaxKind.AnyKeyword) {
      push(node, "uso de `any` é proibido no modo TS Native Strong; escreva o tipo, um tipo genérico, ou `unknown` e estreite com `typeof`, `instanceof` ou `in`");
    }

    if (ts.isIndexSignatureDeclaration(node)) {
      push(node, "index signature aberta é proibida no modo TS Native Strong; escreva o tipo dos valores (`Record<string, number>`) ou use `Map`");
    }

    if (ts.isImportDeclaration(node)) {
      if (
        ts.isStringLiteral(node.moduleSpecifier) &&
        node.moduleSpecifier.text === "native:string"
      ) {
        const clause = node.importClause;
        const validSideEffect = !clause;
        const validEmptyNamed =
          !!clause &&
          !clause.isTypeOnly &&
          !clause.name &&
          (!clause.namedBindings ||
            (ts.isNamedImports(clause.namedBindings) &&
              clause.namedBindings.elements.length === 0));
        const validPublicNamed = !!clause && !clause.name &&
          !!clause.namedBindings && ts.isNamedImports(clause.namedBindings) &&
          hasPublicStringImports(clause.namedBindings);
        if (!validSideEffect && !validEmptyNamed && !validPublicNamed) {
          push(
            node,
            'native:string exige import de ativação ou named imports dos helpers públicos de string',
          );
        }
      }
    }

    if (ts.isWithStatement(node)) {
      push(node, "`with` é proibido no modo TS Native Strong; escreva `objeto.campo`");
    }

    if (ts.isDeleteExpression(node)) {
      validateDeleteOperand(node.expression);
    }

    if (ts.isAsExpression(node) || ts.isTypeAssertionExpression(node)) {
      validateAssertCast(node);
    }

    if (ts.isTypeReferenceNode(node) && ts.isIdentifier(node.typeName)) {
      const symbol = checker.getSymbolAtLocation(node.typeName);
      const nativeMapType = symbolRefersToNativeMap(checker, symbol);
      if (nativeMapType || isLibraryGlobal(checker, node.typeName, "Map")) {
        if (!nativeMapType) {
          push(
            node,
            "uso de Map exige import explícito de native:map (ex.: import { Map } from \"native:map\")",
          );
        } else {
          validateMapTypeArguments(node, node.typeArguments, "tipo Map");
        }
      }

      const nativeSetType = symbolRefersToNativeSet(checker, symbol);
      if (nativeSetType || isLibraryGlobal(checker, node.typeName, "Set")) {
        if (!nativeSetType) {
          push(
            node,
            "uso de Set exige import explícito de native:set (ex.: import { Set } from \"native:set\")",
          );
        } else {
          validateSetTypeArguments(node, node.typeArguments, "tipo Set");
        }
      }

      const nativeDateType = symbolRefersToNativeDate(checker, symbol);
      if (nativeDateType || isLibraryGlobal(checker, node.typeName, "Date")) {
        if (!nativeDateType) {
          push(
            node,
            "uso de Date exige import explícito de native:date (ex.: import { Date } from \"native:date\")",
          );
        }
      }
    }

    const refusedValue = ts.isIdentifier(node) ? refusedLibraryValue(node, checker) ?? refusedBigInt(node, checker) : refusedBigInt(node, checker);
    if (refusedValue !== null) push(node, refusedValue);

    const refusedGlobal = ts.isIdentifier(node) && refusedValue === null ? unsupportedLibraryValue(node, checker) : null;
    if (refusedGlobal !== null) push(node, refusedGlobal);

    const missing = jsonReaders && (ts.isCallExpression(node) || ts.isNewExpression(node)) ? missingReader(checker, node) : null;
    if (missing !== null) {
      const form = checker.typeToString(missing.type);
      if (missing.index < 0) push(node, "a chamada com `...lista` esconde se o JsonReader<T> foi passado; escreva os argumentos um a um");
      else if (isOpenType(checker, missing.type)) {
        push(node, `a forma de ${form} não é conhecida aqui, dentro da função genérica; receba o leitor de quem chama (\`read?: JsonReader<T>\`, de native:json, como último parâmetro) e passe-o adiante`);
      } else if (!readsAnything(missing.type) && !readsNothing(missing.type) && !isJsonCompatibleType(checker, missing.type, "read")) {
        push(node, `${form} não pode ser lido de um JSON no modo TS Native Strong (sem \`any\`, função, Date, Map ou Set; união só de escalares, ou de objeto ou lista com null)`);
      }
    }
    if (ts.isNewExpression(node) && ts.isIdentifier(node.expression)) {
      const symbol = checker.getSymbolAtLocation(node.expression);
      // No wrapper objects: `new String("x")` is not a string, and `typeof`/`===` would tell them apart from primitives.
      if (["String", "Number", "Boolean"].includes(node.expression.text) &&
        symbol?.declarations?.[0]?.getSourceFile().hasNoDefaultLib === true) {
        push(
          node,
          `new ${node.expression.text}(...) cria um objeto-wrapper, que o ts-native não tem; use ${node.expression.text}(...) ou o literal primitivo`,
        );
      }
      const nativeMapCtor = symbolRefersToNativeMap(checker, symbol);
      if (nativeMapCtor || isLibraryGlobal(checker, node.expression, "Map")) {
        if (!nativeMapCtor) {
          push(
            node,
            "new Map exige import explícito de native:map (ex.: import { Map } from \"native:map\")",
          );
        } else {
          validateMapTypeArguments(node, node.typeArguments, "new Map");
        }
      }

      const nativeSetCtor = symbolRefersToNativeSet(checker, symbol);
      if (nativeSetCtor || isLibraryGlobal(checker, node.expression, "Set")) {
        if (!nativeSetCtor) {
          push(
            node,
            "new Set exige import explícito de native:set (ex.: import { Set } from \"native:set\")",
          );
        } else {
          validateSetTypeArguments(node, node.typeArguments, "new Set");
        }
      }

      const nativeDateCtor = symbolRefersToNativeDate(checker, symbol);
      if (nativeDateCtor || isLibraryGlobal(checker, node.expression, "Date")) {
        if (!nativeDateCtor) {
          push(
            node,
            "new Date exige import explícito de native:date (ex.: import { Date } from \"native:date\")",
          );
        }
      }
    }

    if (ts.isBinaryExpression(node) && isAssignmentOperatorToken(node.operatorToken.kind)) {
      validateTypedPropertyWrite(node.left);
    }

    if (ts.isPrefixUnaryExpression(node) || ts.isPostfixUnaryExpression(node)) {
      if (
        node.operator === ts.SyntaxKind.PlusPlusToken ||
        node.operator === ts.SyntaxKind.MinusMinusToken
      ) {
        validateTypedPropertyWrite(node.operand);
      }
    }

    if (ts.isCallExpression(node)) {
      // Also a class reached through a member (`https.Agent()`): `@ts-expect-error` would otherwise hide TS2348 and
      // the call would die at run time with "is not a function".
      if ((ts.isIdentifier(node.expression) || ts.isPropertyAccessExpression(node.expression)) && isKnownClassValue(checker, node.expression)) {
        const calleeText = node.expression.getText();
        push(
          node,
          `classe "${calleeText}" deve ser instanciada com \`new ${calleeText}(...)\`, não chamada como função`,
        );
      }
      if (ts.isIdentifier(node.expression)) {
        const symbol = checker.getSymbolAtLocation(node.expression);
        const nativeDateCall = symbolRefersToNativeDate(checker, symbol);
        if (nativeDateCall || isLibraryGlobal(checker, node.expression, "Date")) {
          if (!nativeDateCall) {
            push(
              node,
              "Date(...) exige import explícito de native:date (ex.: import { Date } from \"native:date\")",
            );
          } else {
            push(
              node,
              "Date() sem `new` é proibido no modo TS Native Strong; use `new Date(...)`",
            );
          }
        }
      }
      if (
        ts.isPropertyAccessExpression(node.expression) &&
        ts.isIdentifier(node.expression.expression)
      ) {
        const base = node.expression.expression;
        const symbol = checker.getSymbolAtLocation(base);
        const nativeDateStatic = symbolRefersToNativeDate(checker, symbol);
        if (
          nativeDateStatic ||
          (isLibraryGlobal(checker, base, "Date") &&
            (node.expression.name.text === "now" ||
              node.expression.name.text === "parse" ||
              node.expression.name.text === "UTC"))
        ) {
          if (!nativeDateStatic) {
            push(
              node,
              "Date.<método> exige import explícito de native:date (ex.: import { Date } from \"native:date\")",
            );
          }
        }
      }
      if (
        ts.isPropertyAccessExpression(node.expression) &&
        ts.isIdentifier(node.expression.expression)
      ) {
        const base = node.expression.expression;
        const symbol = checker.getSymbolAtLocation(base);
        const nativeJsonStatic = symbolRefersToNativeJson(checker, symbol);
        const jsonMethod = node.expression.name.text;
        const looksLikeJsonMethod = jsonMethod === "stringify" || jsonMethod === "parse";
        if (nativeJsonStatic || (isLibraryGlobal(checker, base, "JSON") && looksLikeJsonMethod)) {
          if (!nativeJsonStatic) {
            push(
              node,
              "uso de JSON exige import explícito de native:json (ex.: import { JSON } from \"native:json\")",
            );
          } else if (jsonMethod === "stringify" && node.arguments.length > 0) {
            const candidateTypes = collectJsonStringifyCandidateTypes(
              checker,
              node.arguments[0]!,
            );
            if (!candidateTypes.some((valueType) => isJsonCompatibleType(checker, valueType, "write"))) {
              push(
                node,
                "JSON.stringify no modo TS Native Strong só aceita valores do subset canônico de native:json",
              );
            }
          } else if (jsonMethod === "parse" && node.typeArguments?.length) {
            if (node.arguments.length > 1) {
              push(
                node,
                "JSON.parse<T>(text, reviver) ainda não é suportado no modo TS Native Strong; leia com `JSON.parse<T>(text)` e mude os campos depois",
              );
            }
            const parsedType = checker.getTypeFromTypeNode(node.typeArguments[0]!);
            if (isOpenType(checker, parsedType)) {
              push(
                node,
                `JSON.parse<T>: a forma de ${checker.typeToString(parsedType)} não é conhecida aqui, dentro da função genérica; receba o leitor de quem chama ` +
                  "(`read?: JsonReader<T>`, de native:json, como último parâmetro) e use `jsonReader(read)(texto)`",
              );
            } else if (!isJsonCompatibleType(checker, parsedType, "read")) {
              push(
                node,
                "JSON.parse<T> no modo TS Native Strong exige T dentro do subset canônico de native:json; use em T só texto, número, booleano, `null`, listas, objetos e uniões deles",
              );
            }
          }
        }
      }
      if (ts.isIdentifier(node.expression) && node.expression.text === "eval") {
        push(node, "`eval` é proibido no modo TS Native Strong; um programa nativo não compila texto: escreva a função no programa");
      }
      const refusedForm = refusedLibraryForm(node, checker);
      if (refusedForm !== null) push(node, refusedForm);
    }
    const refusedLocale = refusedIntl(node, checker);
    if (refusedLocale !== null) push(node, refusedLocale);
    const refusedCause = refusedErrorOptions(node, checker);
    if (refusedCause !== null) push(node, refusedCause);

    if (ts.isCallExpression(node)) {
      const why = unicodeStringProblem(node, checker);
      if (why !== null) push(node, why);
    }

    if (ts.isPropertyAccessExpression(node) && node.name.text === "__proto__") {
      push(node, "acesso/mutação de __proto__ é proibido no modo TS Native Strong; use `Object.getPrototypeOf(x)` para ler e `class … extends` para herdar");
    }

    if (node.kind === ts.SyntaxKind.SuperKeyword) {
      if (!currentClass || !classHasExtendsClause(currentClass)) {
        push(node, "uso de `super` só é permitido em classes derivadas");
      }
    }

    if (ts.isForInStatement(node) && stopsOutsideNestedFunctions(node.statement)) {
      push(node, "for-in com await ou yield no corpo ainda não é suportado; percorra `Object.keys(objeto)` com `for...of`");
    }

    if (ts.isPropertyAccessExpression(node)) {
      validateClassMemberAccess(node, currentClass);
      const receiverType = checker.getTypeAtLocation(node.expression);
      if (typeIsString(receiverType)) {
        const member = node.name.text;
        if (member === "__proto__") {
          push(node, "acesso/mutação de __proto__ é proibido no modo TS Native Strong; use `Object.getPrototypeOf(x)` para ler e `class … extends` para herdar");
        } else if (!supportedNativeStringMembers.has(member) && checker.getSymbolAtLocation(node.name) !== undefined) {
          push(
            node,
            `native:string ainda não suporta string.${member}() no modo TS Native Strong; use ${STRING_INSTEAD.get(member) ?? "um template com o texto que você quer"}`,
          );
        } else if (!programHasNativeStringImport) {
          push(
            node,
            'uso de string exige import explícito de native:string (ex.: import "native:string")',
          );
        } else if (
          member !== "length" &&
          member !== "byteLength" &&
          (!ts.isCallExpression(node.parent) || node.parent.expression !== node)
        ) {
          push(
            node,
            `native:string só suporta chamada direta de string.${member}(...); como função, use uma arrow: \`(texto) => texto.${member}(…)\``,
          );
        }
      }
    }

    if (ts.isPrivateIdentifier(node) && !ts.isClassElement(node.parent)) {
      const why = staticPrivateThroughSubclass(node, ts.isPropertyAccessExpression(node.parent) ? node.parent.expression : null, params.program, checker);
      if (why !== null) push(node.parent, why);
    }

    if (ts.isPropertyAccessExpression(node) && !typeIsString(checker.getTypeAtLocation(node.expression))) {
      const called = ts.isCallExpression(node.parent) && node.parent.expression === node;
      const why = isWrittenInPlace(node, checker) || called && node.name.text === "toString" && isLibErrorToString(node, checker) ? null : unsupportedLibMember(params.program, checker.getTypeAtLocation(node.expression), checker.getSymbolAtLocation(node.name), called, node.expression);
      if (why !== null) push(node, why);
    }
    // `const { map } = xs`: the same read, as a pattern.
    if (ts.isBindingElement(node) && ts.isObjectBindingPattern(node.parent) && node.dotDotDotToken === undefined) {
      const key = node.propertyName ?? node.name, from = checker.getTypeAtLocation(node.parent);
      const why = ts.isIdentifier(key) ? unsupportedLibMember(params.program, from, checker.getPropertyOfType(checker.getApparentType(from), key.text), false, null) : null;
      if (why !== null) push(node, why);
    }

    // `m["groups"]`, `RegExp["$1"]`: as `m.groups`. Of a dictionary it is its own key, whatever its name is.
    if (ts.isElementAccessExpression(node) && ts.isStringLiteralLike(node.argumentExpression)) {
      const from = checker.getTypeAtLocation(node.expression);
      const why = typeIsString(from) || checker.getNonNullableType(from).getStringIndexType() !== undefined ? null : unsupportedLibMember(params.program, from, memberOf(node.expression, node.argumentExpression.text, checker), false, null);
      if (why !== null) push(node, why);
    }

    if (ts.isElementAccessExpression(node) && node.argumentExpression) {
      validateClassMemberAccess(node, currentClass);
      const arg = node.argumentExpression;
      const receiver = checker.getTypeAtLocation(node.expression);
      // In `a?.b[0]` the type of `a?.b` has the undefined of the whole chain: the index only runs when there is a value.
      const objType = ts.isOptionalChain(node) ? checker.getNonNullableType(receiver) : receiver;
      if (typeIsString(objType)) {
        push(
          node,
          "acesso indexado/dinâmico em string é proibido; use métodos canônicos de native:string: `texto.charAt(i)`, `texto.charCodeAt(i)`",
        );
      } else if (isNumberLikeType(checker.getTypeAtLocation(arg)) && indexesMixedKinds(checker, objType)) {
        push(node, "índice num valor de mais de um tipo não é suportado no modo TS Native Strong; separe antes com `typeof v === \"string\"`, `Array.isArray(v)` ou `v instanceof Uint8Array`");
      } else if (isArrayLikeType(checker, objType)) {
        const argType = checker.getTypeAtLocation(arg);
        const isStaticLength = ts.isStringLiteralLike(arg) && arg.text === "length";
        if (!isStaticLength && !isNumberLikeType(argType)) {
          push(
            node,
            "indexação de array exige chave numérica no modo TS Native Strong; para chave de texto use um objeto ou `Map`",
          );
        }
      } else if (isTypedArrayLikeType(checker, objType) && isNumberLikeType(checker.getTypeAtLocation(arg))) {
        // `bytes[i]` with a numeric index: the element type is fixed, as in an array.
      } else if (symbolKey(arg) === null) {
        const literalUnion = getLiteralUnionKeys(checker, arg);
        if (!isLiteralKeyExpression(arg) && !literalUnion) {
          push(
            node,
            "acesso dinâmico por chave só é permitido com chave literal (ou união literal fechada); escreva o tipo da chave (`keyof typeof objeto`, `\"a\" | \"b\"`), ou use `Map` para chaves que só se sabem em execução",
          );
        } else {
          const apparent = checker.getApparentType(objType);
          if (!isOpenIndexedType(checker, apparent)) {
            const staticKeys = readStaticKeysFromElementAccess(checker, arg) ?? [];
            for (const key of staticKeys) {
              const symbol = checker.getPropertyOfType(apparent, key);
              if (!symbol) {
                push(
                  node,
                  `acesso por chave fora do layout tipado: "${key}"`,
                );
              } else if (staticKeys.length > 1 && symbol.declarations?.some((one) => ts.isAccessor(one) && !isLiteralAccessor(one) && !one.getSourceFile().hasNoDefaultLib)) {
                push(node, `"${key}" é um \`get\` ou \`set\` de classe, e a chave aqui pode ser mais de uma; escreva cada caso (\`obj["${key}"]\`)`);
              }
            }
          }
        }
      }
    }

    if (
      ts.isPropertyAssignment(node) &&
      propertyKeyText(node.name, checker) === null
    ) {
      push(node, "chave calculada em object literal só com uma constante no modo TS Native Strong; para chave que muda, use Map");
    }

    ts.forEachChild(node, (child) => visit(child, currentClass));
  };

  for (const [at, source] of params.sources.entries()) {
    params.count?.(at, params.sources.length);
    if (source.isDeclarationFile) continue;
    validateTsxSource(source);
    visit(source);
  }

  return violations;
}
