#!/usr/bin/env bun
/**
 * Type annotations for ported Node tests, computed by TypeScript itself: the
 * "infer from usage" code fix annotates every parameter/variable/`this` that is
 * implicitly `any`, and a variable that reads itself in its own initializer
 * (`const server = http.createServer(() => server.close())`) gets the declared
 * return type of the call. Annotations only — Node strips them, so the test
 * logic and its result do not change. Inferred types containing `any` are
 * left out (TS Native Strong rejects them), and an annotation is kept only
 * when it removes implicit-any errors without adding another error.
 *
 *   bun run scripts/node-compat/type-ports.ts [test-http-foo ...]
 */
import ts from "typescript";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

const ROOT = resolve(import.meta.dir, "../..");
const PORTED = join(ROOT, "tests/node/parallel");
const COMMON = join(ROOT, "tests/node/common");
const NATIVE_TYPES = join(ROOT, "packages/ts-native-types/index.d.ts");

// Implicit-any diagnostics the "infer from usage" fix answers.
const INFER_CODES = new Set([7005, 7006, 7008, 7010, 7019, 7022, 7023, 7024, 7031, 7034, 2683]);
// A variable that is `any` because it reads itself in its own initializer.
const SELF_REFERENCE_CODES = new Set([7022, 7023, 7024]);
const MAX_ROUNDS = 6;

const COMPILER_OPTIONS: ts.CompilerOptions = {
  strict: true,
  noEmit: true,
  target: ts.ScriptTarget.ESNext,
  module: ts.ModuleKind.ESNext,
  moduleResolution: ts.ModuleResolutionKind.Bundler,
  allowImportingTsExtensions: true,
  lib: ["lib.es2023.d.ts"],
  types: [],
};

const named = process.argv.slice(2).filter((arg) => !arg.startsWith("--"));
const targets = (named.length > 0
  ? named.map((name) => join(PORTED, name.endsWith(".ts") ? name : `${name}.ts`))
  : readdirSync(PORTED).filter((file) => file.endsWith(".ts")).map((file) => join(PORTED, file)));

const contents = new Map<string, string>();
const versions = new Map<string, number>();
const roots = [...targets, NATIVE_TYPES, ...readdirSync(COMMON).filter((f) => f.endsWith(".ts")).map((f) => join(COMMON, f))];
for (const file of roots) {
  contents.set(file, readFileSync(file, "utf8"));
  versions.set(file, 0);
}

const host: ts.LanguageServiceHost = {
  getCompilationSettings: () => COMPILER_OPTIONS,
  getScriptFileNames: () => roots,
  getScriptVersion: (file) => String(versions.get(file) ?? 0),
  getScriptSnapshot: (file) => {
    const text = contents.get(file) ?? (ts.sys.fileExists(file) ? ts.sys.readFile(file) : undefined);
    return text === undefined ? undefined : ts.ScriptSnapshot.fromString(text);
  },
  getCurrentDirectory: () => ROOT,
  getDefaultLibFileName: (options) => ts.getDefaultLibFilePath(options),
  fileExists: (file) => contents.has(file) || ts.sys.fileExists(file),
  readFile: (file) => contents.get(file) ?? ts.sys.readFile(file),
  readDirectory: ts.sys.readDirectory,
  directoryExists: ts.sys.directoryExists,
  getDirectories: ts.sys.getDirectories,
};
const service = ts.createLanguageService(host, ts.createDocumentRegistry());
const formatOptions = ts.getDefaultFormatCodeSettings();
// A type the fix imports (`NativeTimeout`) is a type-only import: Node has no such export.
const preferences: ts.UserPreferences = { quotePreference: "single", preferTypeOnlyAutoImports: true };

function applyEdits(file: string, edits: readonly ts.TextChange[]): boolean {
  if (edits.length === 0) return false;
  let text = contents.get(file)!;
  // Back to front so earlier offsets stay valid; overlapping edits are skipped.
  const sorted = [...edits].sort((a, b) => b.span.start - a.span.start);
  let limit = Number.POSITIVE_INFINITY;
  for (const edit of sorted) {
    const end = edit.span.start + edit.span.length;
    if (end > limit) continue;
    text = text.slice(0, edit.span.start) + edit.newText + text.slice(end);
    limit = edit.span.start;
  }
  contents.set(file, text);
  versions.set(file, (versions.get(file) ?? 0) + 1);
  return true;
}

function typeTextIsStrong(text: string): boolean {
  return !/\bany\b/.test(text);
}

/** `const x = call(...)` where the call reads `x`: the callee's declared return type. */
function selfReferenceAnnotation(file: string, start: number): ts.TextChange | null {
  const program = service.getProgram()!;
  const source = program.getSourceFile(file)!;
  const checker = program.getTypeChecker();
  let node: ts.Node | undefined = (ts as unknown as { getTokenAtPosition(s: ts.SourceFile, p: number): ts.Node }).getTokenAtPosition(source, start);
  while (node && !ts.isVariableDeclaration(node)) node = node.parent;
  if (!node || !ts.isVariableDeclaration(node) || node.type || !ts.isIdentifier(node.name) || !node.initializer) return null;
  let init: ts.Expression = node.initializer;
  // `http.createServer(...).listen(...)`: the outermost call decides the type.
  if (!ts.isCallExpression(init) && !ts.isNewExpression(init)) return null;
  const calleeType = checker.getTypeAtLocation(init.expression);
  const signatures = ts.isNewExpression(init) ? calleeType.getConstructSignatures() : calleeType.getCallSignatures();
  if (signatures.length === 0) return null;
  const returnTypes = new Set(signatures.map((signature) => checker.typeToString(
    signature.getReturnType(), source, ts.TypeFormatFlags.NoTruncation | ts.TypeFormatFlags.UseFullyQualifiedType)));
  let typeText = returnTypes.size === 1 ? [...returnTypes][0]! : "this";
  // A chain ending in `.on(...)` returns `this`: the type of the whole call.
  if (typeText === "this") typeText = typeTextIn(checker, checker.getTypeAtLocation(init), source, node);
  if (!typeTextIsStrong(typeText) || typeText === "this" || typeText.includes("=>")) return null;
  return { span: { start: node.name.end, length: 0 }, newText: `: ${typeText.replace(/^typeof /, "typeof ")}` };
}

/**
 * A type as text that means the same type in `source`: its name when that name
 * resolves there to the type's own symbol, `import("<module>").Name` when the
 * file binds the name to something else (the net `Server` of a listener in a
 * test that imports http's `Server`).
 */
function typeTextIn(checker: ts.TypeChecker, type: ts.Type, source: ts.SourceFile, at: ts.Node): string {
  const text = checker.typeToString(type, source, ts.TypeFormatFlags.NoTruncation | ts.TypeFormatFlags.UseFullyQualifiedType);
  const symbol = type.aliasSymbol ?? type.getSymbol();
  if (!symbol || !/^[A-Za-z_$][\w$]*$/.test(text)) return text;
  const inScope = checker.getSymbolsInScope(at, ts.SymbolFlags.Type | ts.SymbolFlags.Alias).find((candidate) => candidate.name === text);
  const resolved = inScope && (inScope.flags & ts.SymbolFlags.Alias) !== 0 ? checker.getAliasedSymbol(inScope) : inScope;
  if (resolved === symbol) return text;
  let declaration: ts.Node | undefined = symbol.declarations?.[0];
  while (declaration && !(ts.isModuleDeclaration(declaration) && ts.isStringLiteral(declaration.name))) declaration = declaration.parent;
  if (!declaration) return text;
  return `import("${((declaration as ts.ModuleDeclaration).name as ts.StringLiteral).text}").${text}`;
}

/** `common.mustCall(f)` and the like return a function with f's `this`: look through them. */
function isThisPreservingWrapper(callee: ts.Expression): boolean {
  const name = ts.isPropertyAccessExpression(callee) ? callee.name.text : ts.isIdentifier(callee) ? callee.text : "";
  return /^must(Call|CallAtLeast|Succeed|NotCall)$/.test(name);
}

/**
 * `this` of a function used as a callback (`function onListen() { this.address() }`
 * passed to `server.listen(0, onListen)`): the `this` type of the parameter it is
 * passed to — Node calls listeners with that receiver. A declaration takes it
 * from its references in the file; all of them must agree.
 */
function thisAnnotation(file: string, start: number): ts.TextChange | null {
  const program = service.getProgram()!;
  const source = program.getSourceFile(file)!;
  const checker = program.getTypeChecker();
  let node: ts.Node | undefined = (ts as unknown as { getTokenAtPosition(s: ts.SourceFile, p: number): ts.Node }).getTokenAtPosition(source, start);
  while (node && !ts.isFunctionDeclaration(node) && !ts.isFunctionExpression(node)) node = node.parent;
  if (!node) return null;
  const fn = node as ts.FunctionDeclaration | ts.FunctionExpression;
  const first = fn.parameters[0];
  if (first && ts.isIdentifier(first.name) && first.name.text === "this") return null;
  const uses: ts.Expression[] = [];
  if (ts.isFunctionDeclaration(fn)) {
    if (!fn.name) return null;
    for (const symbol of service.findReferences(file, fn.name.getStart(source)) ?? []) {
      for (const reference of symbol.references) {
        if (reference.fileName !== file || reference.isDefinition) continue;
        let token: ts.Node | undefined = (ts as unknown as { getTokenAtPosition(s: ts.SourceFile, p: number): ts.Node }).getTokenAtPosition(source, reference.textSpan.start);
        if (token && ts.isIdentifier(token)) uses.push(token);
      }
    }
  } else {
    uses.push(fn);
  }
  const thisTypes = new Set<string>();
  for (const use of uses) {
    let outer: ts.Expression = use;
    while (ts.isCallExpression(outer.parent) && outer.parent.arguments.includes(outer) && isThisPreservingWrapper(outer.parent.expression)) {
      outer = outer.parent;
    }
    if (!ts.isCallExpression(outer.parent) && !ts.isNewExpression(outer.parent)) return null;
    const contextual = checker.getContextualType(outer);
    if (!contextual) return null;
    for (const signature of contextual.getNonNullableType().getCallSignatures()) {
      const thisParameter = signature.thisParameter;
      if (!thisParameter) continue;
      const thisType = checker.getTypeOfSymbolAtLocation(thisParameter, outer);
      thisTypes.add(typeTextIn(checker, thisType, source, fn));
    }
  }
  if (thisTypes.size !== 1) return null;
  const typeText = [...thisTypes][0]!;
  if (!typeTextIsStrong(typeText) || typeText === "unknown" || typeText === "void") return null;
  return { span: { start: fn.parameters.pos, length: 0 }, newText: fn.parameters.length > 0 ? `this: ${typeText}, ` : `this: ${typeText}` };
}

/**
 * A parameter of a function declaration typed by its call sites: the union of
 * the (widened) argument types, with `undefined` when a call leaves it out.
 * Annotation only, so the test's result does not change.
 */
function callSiteParameterAnnotation(file: string, start: number): ts.TextChange | null {
  const program = service.getProgram()!;
  const source = program.getSourceFile(file)!;
  const checker = program.getTypeChecker();
  let node: ts.Node | undefined = (ts as unknown as { getTokenAtPosition(s: ts.SourceFile, p: number): ts.Node }).getTokenAtPosition(source, start);
  while (node && !ts.isParameter(node)) node = node.parent;
  if (!node || !ts.isParameter(node) || node.type || !ts.isIdentifier(node.name) || node.dotDotDotToken) return null;
  const parameter = node;
  const fn = parameter.parent;
  if (!ts.isFunctionDeclaration(fn) || !fn.name) return null;
  const index = fn.parameters.indexOf(parameter);
  const types = new Set<string>();
  let calls = 0;
  // A call that leaves the argument out makes the parameter optional (`p?: T`).
  let omitted = false;
  for (const symbol of service.findReferences(file, fn.name.getStart(source)) ?? []) {
    for (const reference of symbol.references) {
      if (reference.fileName !== file || reference.isDefinition) continue;
      const token = (ts as unknown as { getTokenAtPosition(s: ts.SourceFile, p: number): ts.Node }).getTokenAtPosition(source, reference.textSpan.start);
      const call = token.parent;
      // Passed as a value (a listener): the parameter type of the signature it meets.
      if ((ts.isCallExpression(call) || ts.isNewExpression(call)) && call.arguments?.includes(token as ts.Expression)) {
        const contextual = checker.getContextualType(token as ts.Expression);
        const signature = contextual?.getNonNullableType().getCallSignatures()[0];
        if (!signature) return null;
        const parameterSymbol = signature.parameters[index];
        calls += 1;
        if (parameterSymbol === undefined) {
          types.add("undefined");
          continue;
        }
        const text = checker.typeToString(checker.getTypeOfSymbolAtLocation(parameterSymbol, token), source, ts.TypeFormatFlags.NoTruncation);
        if (!typeTextIsStrong(text) || text === "never") return null;
        types.add(text);
        continue;
      }
      if (!ts.isCallExpression(call) || call.expression !== token) return null;
      if (call.arguments.some((arg) => ts.isSpreadElement(arg))) return null;
      calls += 1;
      const arg = call.arguments[index];
      if (arg === undefined) {
        omitted = true;
        continue;
      }
      const type = checker.getBaseTypeOfLiteralType(checker.getTypeAtLocation(arg));
      const text = checker.typeToString(type, source, ts.TypeFormatFlags.NoTruncation);
      if (!typeTextIsStrong(text) || text === "never" || text === "unknown") return null;
      types.add(text);
    }
  }
  if (calls === 0) return null;
  if (types.size === 0) {
    // Never passed: what it receives is undefined.
    return omitted && !parameter.initializer ? { span: { start: parameter.name.end, length: 0 }, newText: "?: undefined" } : null;
  }
  const parts = [...types].map((text) => (text.includes("=>") ? `(${text})` : text));
  const optional = omitted && !parameter.initializer && fn.parameters.slice(index + 1).every((later) => later.questionToken !== undefined || later.initializer !== undefined || later.dotDotDotToken !== undefined);
  return { span: { start: parameter.name.end, length: 0 }, newText: `${optional ? "?" : ""}: ${parts.join(" | ")}${omitted && !optional && !parameter.initializer ? " | undefined" : ""}` };
}

/**
 * A callback's parameter past the ones its contextual signature provides
 * (`res.on('end', (d) => ...)`: 'end' passes nothing): optional `unknown`,
 * which is what it receives. Kept only if the body still type-checks.
 */
function beyondContextParameter(file: string, start: number): ts.TextChange | null {
  const program = service.getProgram()!;
  const source = program.getSourceFile(file)!;
  const checker = program.getTypeChecker();
  let node: ts.Node | undefined = (ts as unknown as { getTokenAtPosition(s: ts.SourceFile, p: number): ts.Node }).getTokenAtPosition(source, start);
  while (node && !ts.isParameter(node)) node = node.parent;
  if (!node || !ts.isParameter(node) || node.type || !ts.isIdentifier(node.name) || node.dotDotDotToken || node.initializer) return null;
  const fn = node.parent;
  if (!ts.isArrowFunction(fn) && !ts.isFunctionExpression(fn)) return null;
  const contextual = checker.getContextualType(fn);
  const signature = contextual?.getNonNullableType().getCallSignatures()[0];
  if (!signature) return null;
  if (fn.parameters.indexOf(node) < signature.parameters.length) return null;
  return { span: { start: node.name.end, length: 0 }, newText: "?: unknown" };
}

/** Errors of a file: [implicit-any ones, the others]. */
function errorCounts(file: string): [number, number] {
  let implicit = 0;
  let other = 0;
  for (const d of service.getSemanticDiagnostics(file)) {
    if (INFER_CODES.has(d.code)) implicit += 1;
    else other += 1;
  }
  return [implicit, other];
}

function candidateEdits(file: string, diagnostic: ts.Diagnostic): ts.TextChange[] {
  const start = diagnostic.start!;
  const end = start + (diagnostic.length ?? 0);
  // A parameter of a function declaration receives what its call sites pass: that type
  // comes first. "Infer from usage" guesses from the body (`net.createConnection(port)`
  // gave `port: NetConnectOpts` to a number), and a wrong type is a silent miscompile in ntsc.
  if (diagnostic.code === 7006) {
    const annotation = callSiteParameterAnnotation(file, start);
    if (annotation) return [annotation];
  }
  let fixEdits: readonly ts.TextChange[] = [];
  try {
    const fixes = service.getCodeFixesAtPosition(file, start, end, [diagnostic.code], formatOptions, preferences);
    const infer = fixes.find((fix) => fix.fixName === "inferFromUsage");
    if (infer) fixEdits = infer.changes.filter((change) => change.fileName === file).flatMap((change) => change.textChanges);
  } catch {
    fixEdits = [];
  }
  if (fixEdits.length > 0 && fixEdits.every((edit) => typeTextIsStrong(edit.newText))) return [...fixEdits];
  // Some of the inferred annotations hold `any`: keep the others.
  const strongEdits = fixEdits.filter((edit) => typeTextIsStrong(edit.newText));
  if (strongEdits.length > 0) return strongEdits;
  if (diagnostic.code === 7006) {
    const annotation = callSiteParameterAnnotation(file, start) ?? beyondContextParameter(file, start);
    if (annotation) return [annotation];
  }
  if (diagnostic.code === 2683) {
    const annotation = thisAnnotation(file, start);
    if (annotation) return [annotation];
  }
  if (SELF_REFERENCE_CODES.has(diagnostic.code) || diagnostic.code === 7005) {
    const annotation = selfReferenceAnnotation(file, start);
    if (annotation) return [annotation];
  }
  return [];
}

/**
 * TS Native Strong has no dynamic key access (only literal keys or a closed
 * literal union). A read `record[key]` of a string-indexed object with a
 * computed key becomes `common.getKey(record, key)` and a write
 * `record[key] = v` becomes `common.setKey(record, key, v)` — the same
 * lookup and store in JavaScript, so the test's result does not change.
 * Innermost accesses first, one round at a time; a rewrite is kept only when it
 * adds no TypeScript error.
 */
const DYNAMIC_KEY_NOTE = "// Adapted for TS Native Strong: computed keys of string-indexed objects go through common.getKey/setKey.";

function commonNamespace(source: ts.SourceFile): string | null {
  for (const statement of source.statements) {
    if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier)) continue;
    if (!statement.moduleSpecifier.text.endsWith("/common/index.ts")) continue;
    const bindings = statement.importClause?.namedBindings;
    if (bindings && ts.isNamespaceImport(bindings)) return bindings.name.text;
  }
  return null;
}

/**
 * Keys the native types declare as strings but that are Symbols in Node (http2.sensitiveHeaders):
 * getKey/setKey only see string keys, so the rewrite would change the result.
 */
const SYMBOL_VALUED_KEYS = /\bsensitiveHeaders\b/;

function isDynamicKeyAccess(checker: ts.TypeChecker, node: ts.ElementAccessExpression): boolean {
  const key = node.argumentExpression;
  if (SYMBOL_VALUED_KEYS.test(key.getText())) return false;
  if (ts.isStringLiteralLike(key) || ts.isNumericLiteral(key)) return false;
  const keyType = checker.getTypeAtLocation(key);
  const literal = (type: ts.Type): boolean => (type.getFlags() & (ts.TypeFlags.StringLiteral | ts.TypeFlags.NumberLiteral)) !== 0;
  if (literal(keyType) || (keyType.isUnion() && keyType.types.every(literal))) return false;
  const receiver = checker.getApparentType(checker.getTypeAtLocation(node.expression));
  if ((receiver.getFlags() & ts.TypeFlags.StringLike) !== 0) return false;
  if (checker.getIndexInfoOfType(receiver, ts.IndexKind.Number) !== undefined && checker.getIndexInfoOfType(receiver, ts.IndexKind.String) === undefined) return false;
  if (receiver.getSymbol()?.getName() === "Array" || checker.isArrayType(receiver) || checker.isTupleType(receiver)) return false;
  return checker.getIndexInfoOfType(receiver, ts.IndexKind.String) !== undefined;
}

/** `import "../common/index.ts"` (side effect only): the same module bound as `common`. */
function sideEffectCommonImport(source: ts.SourceFile): ts.ImportDeclaration | null {
  for (const statement of source.statements) {
    if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier)) continue;
    if (statement.moduleSpecifier.text.endsWith("/common/index.ts") && statement.importClause === undefined) return statement;
  }
  return null;
}

function dynamicKeyEdits(file: string): ts.TextChange[] {
  const program = service.getProgram()!;
  const source = program.getSourceFile(file)!;
  const checker = program.getTypeChecker();
  let common = commonNamespace(source);
  const edits: ts.TextChange[] = [];
  if (common === null) {
    // Bind the side-effect import (the module runs once either way) unless `common` is taken.
    const sideEffect = sideEffectCommonImport(source);
    if (sideEffect === null || /\bcommon\b/.test(source.text.replace(sideEffect.getText(source), ""))) return [];
    common = "common";
    edits.push({ span: { start: sideEffect.getStart(source), length: sideEffect.getEnd() - sideEffect.getStart(source) }, newText: `import * as common from ${sideEffect.moduleSpecifier.getText(source)};` });
  }
  const before = edits.length;
  const containsDynamic = (node: ts.Node): boolean => {
    let found = false;
    const look = (child: ts.Node): void => {
      if (found) return;
      if (ts.isElementAccessExpression(child) && isDynamicKeyAccess(checker, child)) found = true;
      else ts.forEachChild(child, look);
    };
    ts.forEachChild(node, look);
    return found;
  };
  const visit = (node: ts.Node): void => {
    if (ts.isElementAccessExpression(node) && isDynamicKeyAccess(checker, node) && !containsDynamic(node)) {
      const parent = node.parent;
      const record = node.expression.getText(source);
      const key = node.argumentExpression.getText(source);
      if (ts.isBinaryExpression(parent) && parent.left === node) {
        if (parent.operatorToken.kind === ts.SyntaxKind.EqualsToken) {
          edits.push({ span: { start: parent.getStart(source), length: parent.getEnd() - parent.getStart(source) }, newText: `${common}.setKey(${record}, ${key}, ${parent.right.getText(source)})` });
        }
        return;
      }
      if (ts.isCallExpression(parent) && parent.expression === node) return;
      if (ts.isDeleteExpression(parent) || ts.isPrefixUnaryExpression(parent) || ts.isPostfixUnaryExpression(parent)) return;
      // `!` keeps the type the access had (`record[key]` is not undefined to
      // TypeScript); it is erased, so Node runs the same lookup.
      const bang = ts.isNonNullExpression(parent) ? "" : "!";
      edits.push({ span: { start: node.getStart(source), length: node.getEnd() - node.getStart(source) }, newText: `${common}.getKey(${record}, ${key})${bang}` });
      return;
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  // The import alone changes nothing: only with a rewritten access.
  return edits.length > before ? edits : [];
}

/**
 * `const options = { port: undefined }` and later `options.port = 80`: the
 * property's type is `undefined`, so the write fails to type-check. The
 * initializer becomes `undefined as number | undefined` (the type the writes
 * store) — a type-only change, erased in Node.
 */
function undefinedPropertyWidenings(file: string): ts.TextChange[] {
  const program = service.getProgram()!;
  const source = program.getSourceFile(file)!;
  const checker = program.getTypeChecker();
  const widened = new Map<ts.PropertyAssignment, Set<string>>();
  for (const diagnostic of service.getSemanticDiagnostics(file)) {
    if (diagnostic.code !== 2322 || diagnostic.start === undefined) continue;
    if (!ts.flattenDiagnosticMessageText(diagnostic.messageText, " ").includes("to type 'undefined'")) continue;
    let node: ts.Node | undefined = (ts as unknown as { getTokenAtPosition(s: ts.SourceFile, p: number): ts.Node }).getTokenAtPosition(source, diagnostic.start);
    while (node && !(ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.EqualsToken)) node = node.parent;
    if (!node || !ts.isBinaryExpression(node) || !ts.isPropertyAccessExpression(node.left)) continue;
    const declaration = checker.getSymbolAtLocation(node.left.name)?.valueDeclaration;
    if (!declaration || !ts.isPropertyAssignment(declaration)) continue;
    if (!ts.isIdentifier(declaration.initializer) || declaration.initializer.text !== "undefined") continue;
    const type = checker.getBaseTypeOfLiteralType(checker.getTypeAtLocation(node.right));
    const text = checker.typeToString(type, source, ts.TypeFormatFlags.NoTruncation);
    if (!typeTextIsStrong(text) || text === "undefined") continue;
    const types = widened.get(declaration) ?? new Set<string>();
    types.add(text);
    widened.set(declaration, types);
  }
  const edits: ts.TextChange[] = [];
  for (const [declaration, types] of widened) {
    const initializer = declaration.initializer;
    edits.push({ span: { start: initializer.getStart(source), length: initializer.getWidth(source) }, newText: `undefined as ${[...types].join(" | ")} | undefined` });
  }
  return edits;
}

/**
 * `const options = { port }` and later `options.path = "/x"`: the literal's
 * type has no `path`. The declaration takes the type the variable is used as —
 * the object member of the parameter it is passed to that has the property
 * (`http.get(options)`: RequestOptions). Annotation only; the object Node
 * builds does not change.
 */
function objectUseAnnotations(file: string): ts.TextChange[] {
  const program = service.getProgram()!;
  const source = program.getSourceFile(file)!;
  const checker = program.getTypeChecker();
  const annotated = new Map<ts.VariableDeclaration, string>();
  for (const diagnostic of service.getSemanticDiagnostics(file)) {
    if (diagnostic.code !== 2339 || diagnostic.start === undefined) continue;
    let node: ts.Node | undefined = (ts as unknown as { getTokenAtPosition(s: ts.SourceFile, p: number): ts.Node }).getTokenAtPosition(source, diagnostic.start);
    while (node && !ts.isPropertyAccessExpression(node)) node = node.parent;
    if (!node || !ts.isPropertyAccessExpression(node) || !ts.isIdentifier(node.expression)) continue;
    const write = node.parent;
    if (!ts.isBinaryExpression(write) || write.left !== node || write.operatorToken.kind !== ts.SyntaxKind.EqualsToken) continue;
    const declaration = checker.getSymbolAtLocation(node.expression)?.valueDeclaration;
    if (!declaration || !ts.isVariableDeclaration(declaration) || declaration.type || !declaration.initializer) continue;
    if (!ts.isObjectLiteralExpression(declaration.initializer) || !ts.isIdentifier(declaration.name)) continue;
    if (annotated.has(declaration)) continue;
    const property = node.name.text;
    let chosen: string | null = null;
    for (const symbol of service.findReferences(file, declaration.name.getStart(source)) ?? []) {
      for (const reference of symbol.references) {
        if (reference.fileName !== file || reference.isDefinition || chosen !== null) continue;
        const token = (ts as unknown as { getTokenAtPosition(s: ts.SourceFile, p: number): ts.Node }).getTokenAtPosition(source, reference.textSpan.start);
        const call = token.parent;
        if (!(ts.isCallExpression(call) || ts.isNewExpression(call)) || !call.arguments?.includes(token as ts.Expression)) continue;
        const contextual = checker.getContextualType(token as ts.Expression);
        if (!contextual) continue;
        const members = contextual.isUnion() ? contextual.types : [contextual];
        for (const member of members) {
          if ((member.getFlags() & ts.TypeFlags.Object) === 0) continue;
          if (!checker.getPropertyOfType(member, property)) continue;
          const text = typeTextIn(checker, member, source, declaration);
          if (typeTextIsStrong(text) && !text.includes("{")) chosen = text;
          break;
        }
      }
    }
    // Not passed anywhere typed (`expectHeaders.authorization = ...` and a
    // deepStrictEqual against it): an open record of the value types it holds.
    if (chosen === null && !declaration.initializer.properties.some((member) => !ts.isPropertyAssignment(member))) {
      const valueTypes = new Set<string>();
      for (const member of declaration.initializer.properties) {
        const type = checker.getBaseTypeOfLiteralType(checker.getTypeAtLocation((member as ts.PropertyAssignment).initializer));
        valueTypes.add(checker.typeToString(type, source, ts.TypeFormatFlags.NoTruncation));
      }
      valueTypes.add(checker.typeToString(checker.getBaseTypeOfLiteralType(checker.getTypeAtLocation(write.right)), source, ts.TypeFormatFlags.NoTruncation));
      const union = [...valueTypes].filter((text) => text !== "never").join(" | ");
      if (union.length > 0 && typeTextIsStrong(union) && !union.includes("{") && !union.includes("=>")) chosen = `Record<string, ${union}>`;
    }
    if (chosen !== null) annotated.set(declaration, chosen);
  }
  const edits: ts.TextChange[] = [];
  for (const [declaration, text] of annotated) {
    edits.push({ span: { start: declaration.name.end, length: 0 }, newText: `: ${text}` });
  }
  return edits;
}

/** `this` used directly in the function's own body (not in a nested function). */
function usesOwnThis(fn: ts.FunctionLikeDeclaration): boolean {
  let found = false;
  const look = (node: ts.Node): void => {
    if (found) return;
    if (node.kind === ts.SyntaxKind.ThisKeyword) {
      found = true;
      return;
    }
    if (ts.isFunctionDeclaration(node) || ts.isFunctionExpression(node) || ts.isClassLike(node)) return;
    ts.forEachChild(node, look);
  };
  if (fn.body) ts.forEachChild(fn.body, look);
  return found;
}

/**
 * A callback that uses `this` gets the receiver type written out even when
 * TypeScript takes it from the contextual type (ts-native compiles the function
 * on its own: an unannotated `this` is `any` there, and Strong rejects it).
 */
function receiverAnnotations(file: string): ts.TextChange[] {
  const program = service.getProgram()!;
  const source = program.getSourceFile(file)!;
  const edits: ts.TextChange[] = [];
  const visit = (node: ts.Node): void => {
    if ((ts.isFunctionExpression(node) || ts.isFunctionDeclaration(node)) && usesOwnThis(node)) {
      const first = node.parameters[0];
      if (!(first && ts.isIdentifier(first.name) && first.name.text === "this")) {
        const annotation = thisAnnotation(file, node.getStart(source));
        if (annotation) edits.push(annotation);
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return edits;
}

/**
 * A value TypeScript sees as possibly null/undefined where the test knows it is
 * set (`req.url`, `res.socket`): a non-null assertion `!`, which is erased —
 * Node runs the same code. Only for diagnostics whose sole complaint is the
 * missing `null`/`undefined` narrowing.
 */
const NULLISH_CODES = new Set([18047, 18048, 18049, 2531, 2532]);

function nonNullAssertions(file: string): ts.TextChange[] {
  const program = service.getProgram()!;
  const source = program.getSourceFile(file)!;
  const edits: ts.TextChange[] = [];
  const seen = new Set<number>();
  for (const diagnostic of service.getSemanticDiagnostics(file)) {
    if (diagnostic.start === undefined || diagnostic.length === undefined) continue;
    const text = ts.flattenDiagnosticMessageText(diagnostic.messageText, " ");
    const nullishArgument = ((diagnostic.code === 2345 || diagnostic.code === 2322) &&
      /^(Argument of type|Type) '.+ \| (undefined|null)' is not assignable to (parameter of )?type '[^']+'\.\s+Type '(undefined|null)' is not assignable/.test(text)) ||
      (diagnostic.code === 2769 && /Argument of type '[^']+ \| (undefined|null)' is not assignable to parameter of type '[^']+'\.\s+Type '(undefined|null)' is not assignable/.test(text));
    if (!NULLISH_CODES.has(diagnostic.code) && !nullishArgument) continue;
    if (diagnostic.code === 2769) {
      // The span is the call: assert each argument that may be null/undefined.
      let call: ts.Node | undefined = (ts as unknown as { getTokenAtPosition(s: ts.SourceFile, p: number): ts.Node }).getTokenAtPosition(source, diagnostic.start);
      while (call && !ts.isCallExpression(call)) call = call.parent;
      if (!call || !ts.isCallExpression(call)) continue;
      const checker = program.getTypeChecker();
      for (const arg of call.arguments) {
        const type = checker.getTypeAtLocation(arg);
        const nullable = type.isUnion() && type.types.some((member) => (member.getFlags() & (ts.TypeFlags.Undefined | ts.TypeFlags.Null)) !== 0);
        if (!nullable || seen.has(arg.getEnd())) continue;
        seen.add(arg.getEnd());
        const plain = ts.isIdentifier(arg) || ts.isPropertyAccessExpression(arg) || ts.isElementAccessExpression(arg) || ts.isCallExpression(arg);
        edits.push(plain
          ? { span: { start: arg.getEnd(), length: 0 }, newText: "!" }
          : { span: { start: arg.getStart(source), length: arg.getEnd() - arg.getStart(source) }, newText: `(${arg.getText(source)})!` });
      }
      continue;
    }
    let node: ts.Node | undefined = (ts as unknown as { getTokenAtPosition(s: ts.SourceFile, p: number): ts.Node }).getTokenAtPosition(source, diagnostic.start);
    const end = diagnostic.start + diagnostic.length;
    while (node && node.parent && node.parent.getStart(source) >= diagnostic.start && node.parent.getEnd() <= end) node = node.parent;
    if (!node || !ts.isExpression(node)) continue;
    // A property of an object literal: the diagnostic spans its name (`ciphers: x`), and a `!`
    // there is a syntax error; the value is what is asserted. A shorthand one (`{ x }`) is left.
    if (ts.isShorthandPropertyAssignment(node.parent) && node.parent.name === node) continue;
    if (ts.isPropertyAssignment(node.parent) && node.parent.name === node) node = node.parent.initializer;
    if (seen.has(node.getEnd())) continue;
    const parent = node.parent;
    if (ts.isBinaryExpression(parent) && parent.left === node && parent.operatorToken.kind === ts.SyntaxKind.EqualsToken) continue;
    seen.add(node.getEnd());
    const simple = ts.isIdentifier(node) || ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node) || ts.isCallExpression(node);
    if (simple) edits.push({ span: { start: node.getEnd(), length: 0 }, newText: "!" });
    else edits.push({ span: { start: node.getStart(source), length: node.getEnd() - node.getStart(source) }, newText: `(${node.getText(source)})!` });
  }
  return edits;
}

/**
 * `for (const m of ['abort', 'destroy']) req[m]()`: the key is a string, which
 * Strong refuses. With `as const` on the array the key is the closed union
 * `'abort' | 'destroy'` (Strong accepts it); the assertion is erased in Node.
 * Also the parameter of `[...].forEach((m) => ...)` / `.map`.
 */
function literalKeyArrays(file: string): ts.TextChange[] {
  const program = service.getProgram()!;
  const source = program.getSourceFile(file)!;
  const checker = program.getTypeChecker();
  const arrays = new Set<ts.ArrayLiteralExpression>();
  const stringArray = (node: ts.Node | undefined): node is ts.ArrayLiteralExpression =>
    node !== undefined && ts.isArrayLiteralExpression(node) && node.elements.length > 0 &&
    node.elements.every((element) => ts.isStringLiteralLike(element)) &&
    !(ts.isAsExpression(node.parent) && node.parent.type.getText(source) === "const");
  const visit = (node: ts.Node): void => {
    if (ts.isElementAccessExpression(node) && ts.isIdentifier(node.argumentExpression)) {
      const declaration = checker.getSymbolAtLocation(node.argumentExpression)?.valueDeclaration;
      if (declaration && ts.isVariableDeclaration(declaration) && ts.isVariableDeclarationList(declaration.parent) &&
        ts.isForOfStatement(declaration.parent.parent) && stringArray(declaration.parent.parent.expression)) {
        arrays.add(declaration.parent.parent.expression);
      }
      if (declaration && ts.isParameter(declaration) && (ts.isArrowFunction(declaration.parent) || ts.isFunctionExpression(declaration.parent)) &&
        declaration.parent.parameters[0] === declaration) {
        const call = declaration.parent.parent;
        if (ts.isCallExpression(call) && ts.isPropertyAccessExpression(call.expression) &&
          /^(forEach|map)$/.test(call.expression.name.text) && stringArray(call.expression.expression)) {
          arrays.add(call.expression.expression);
        }
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return [...arrays].map((array) => ts.isPropertyAccessExpression(array.parent)
    ? { span: { start: array.getStart(source), length: array.getEnd() - array.getStart(source) }, newText: `(${array.getText(source)} as const)` }
    : { span: { start: array.getEnd(), length: 0 }, newText: " as const" });
}

/**
 * `const req = http.request(...).on('response', () => req.destroy())`: the
 * variable reads itself in its own initializer. ts-native's checker types it
 * `any` there (and Strong refuses it) even where this checker resolves it, so
 * the declaration gets the call's declared return type up front.
 */
function selfReferenceDeclarations(file: string): ts.TextChange[] {
  const program = service.getProgram()!;
  const source = program.getSourceFile(file)!;
  const edits: ts.TextChange[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isVariableDeclaration(node) && !node.type && ts.isIdentifier(node.name) && node.initializer &&
      (ts.isCallExpression(node.initializer) || ts.isNewExpression(node.initializer))) {
      const name = node.name.text;
      let reads = false;
      const look = (child: ts.Node): void => {
        if (reads) return;
        if (ts.isIdentifier(child) && child.text === name) reads = true;
        else ts.forEachChild(child, look);
      };
      look(node.initializer);
      if (reads) {
        const annotation = selfReferenceAnnotation(file, node.name.getStart(source));
        if (annotation) edits.push(annotation);
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return edits;
}

/**
 * After `stream.setEncoding(...)` the 'data' chunks of that stream are strings
 * (Node decodes them, and so does ntsc's stream runtime), while the d.ts
 * listener says Buffer: a wrong static type is a silent miscompile in ntsc
 * (`typeof`, `+=`, `.length`). The untyped first parameter of a 'data'
 * listener on a variable the file calls setEncoding on gets `: string` (the
 * generic `on(event: string, ...)` overload takes it). Only plain identifiers:
 * a property (`x.socket`) is one symbol for every object.
 */
function encodedDataChunkAnnotations(file: string): ts.TextChange[] {
  const program = service.getProgram()!;
  const source = program.getSourceFile(file)!;
  const checker = program.getTypeChecker();
  const encoded = new Set<ts.Symbol>();
  const listeners: [ts.Symbol, ts.ParameterDeclaration][] = [];
  const receiver = (expression: ts.Expression): ts.Symbol | undefined => {
    let inner = expression;
    while (ts.isParenthesizedExpression(inner) || ts.isNonNullExpression(inner)) inner = inner.expression;
    return ts.isIdentifier(inner) ? checker.getSymbolAtLocation(inner) : undefined;
  };
  const listenerFunction = (argument: ts.Expression | undefined): ts.FunctionLikeDeclaration | undefined => {
    let inner = argument;
    // common.mustCall(fn) and the like pass fn's parameters through.
    while (inner && ts.isCallExpression(inner) && isThisPreservingWrapper(inner.expression)) inner = inner.arguments[0];
    return inner && (ts.isArrowFunction(inner) || ts.isFunctionExpression(inner)) ? inner : undefined;
  };
  const visit = (node: ts.Node): void => {
    if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)) {
      const method = node.expression.name.text;
      const symbol = receiver(node.expression.expression);
      if (symbol && method === "setEncoding") encoded.add(symbol);
      if (symbol && /^(on|once|addListener|prependListener|prependOnceListener)$/.test(method) &&
          node.arguments[0] && ts.isStringLiteralLike(node.arguments[0]) && node.arguments[0].text === "data") {
        const fn = listenerFunction(node.arguments[1]);
        const first = fn?.parameters.find((parameter) => !(ts.isIdentifier(parameter.name) && parameter.name.text === "this"));
        if (first && !first.type && ts.isIdentifier(first.name) && !first.dotDotDotToken) listeners.push([symbol, first]);
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  const edits: ts.TextChange[] = [];
  for (const [symbol, parameter] of listeners) {
    if (!encoded.has(symbol)) continue;
    // `(chunk) =>` keeps its parentheses; a bare `chunk =>` gets them.
    const fn = parameter.parent as ts.FunctionLikeDeclaration;
    const bare = ts.isArrowFunction(fn) && fn.parameters.length === 1 && source.text[parameter.getStart(source) - 1] !== "(";
    if (bare) {
      edits.push({ span: { start: parameter.getStart(source), length: parameter.getWidth(source) }, newText: `(${parameter.name.getText(source)}: string)` });
    } else {
      edits.push({ span: { start: parameter.name.end, length: 0 }, newText: ": string" });
    }
  }
  return edits;
}

const dryRun = process.argv.includes("--dry");
const changedFiles = new Set<string>();
const keyAdaptedFiles = new Set<string>();
/** Errors other than implicit-any and null/undefined narrowing (which the `!` pass answers). */
function nonNullishErrors(file: string): number {
  let count = 0;
  for (const d of service.getSemanticDiagnostics(file)) {
    if (INFER_CODES.has(d.code) || NULLISH_CODES.has(d.code)) continue;
    count += 1;
  }
  return count;
}

for (const file of targets) {
  const edits = [...receiverAnnotations(file), ...undefinedPropertyWidenings(file), ...objectUseAnnotations(file), ...literalKeyArrays(file), ...selfReferenceDeclarations(file), ...encodedDataChunkAnnotations(file)];
  if (edits.length === 0) continue;
  const otherBefore = nonNullishErrors(file);
  const before = contents.get(file)!;
  applyEdits(file, edits);
  const otherAfter = nonNullishErrors(file);
  if (otherAfter > otherBefore) {
    contents.set(file, before);
    versions.set(file, (versions.get(file) ?? 0) + 1);
  } else {
    changedFiles.add(file);
  }
}
for (const file of targets) {
  for (let round = 0; round < MAX_ROUNDS; round += 1) {
    const edits = dynamicKeyEdits(file);
    if (edits.length === 0) break;
    const [, otherBefore] = errorCounts(file);
    const before = contents.get(file)!;
    applyEdits(file, edits);
    const [, otherAfter] = errorCounts(file);
    if (otherAfter > otherBefore) {
      contents.set(file, before);
      versions.set(file, (versions.get(file) ?? 0) + 1);
      break;
    }
    changedFiles.add(file);
    keyAdaptedFiles.add(file);
  }
  const text = contents.get(file)!;
  if (keyAdaptedFiles.has(file) && !text.includes(DYNAMIC_KEY_NOTE)) {
    const lines = text.split("\n");
    const headerEnd = lines.findIndex((line) => !line.startsWith("//"));
    lines.splice(headerEnd < 0 ? 0 : headerEnd, 0, DYNAMIC_KEY_NOTE);
    contents.set(file, lines.join("\n"));
    versions.set(file, (versions.get(file) ?? 0) + 1);
  }
}

// Non-null assertions: kept when the file has fewer errors after them.
for (const file of targets) {
  for (let round = 0; round < MAX_ROUNDS; round += 1) {
    const edits = nonNullAssertions(file);
    if (edits.length === 0) break;
    const [implicitBefore, otherBefore] = errorCounts(file);
    const before = contents.get(file)!;
    applyEdits(file, edits);
    const [implicitAfter, otherAfter] = errorCounts(file);
    if (implicitAfter + otherAfter >= implicitBefore + otherBefore) {
      contents.set(file, before);
      versions.set(file, (versions.get(file) ?? 0) + 1);
      break;
    }
    changedFiles.add(file);
  }
}

// Each annotation is kept only when it removes implicit-any errors without
// adding any other error (an inference from usage can be too narrow).
for (const file of targets) {
  for (let round = 0; round < MAX_ROUNDS; round += 1) {
    let [implicit, other] = errorCounts(file);
    if (implicit === 0) break;
    let kept = 0;
    const tried = new Set<string>();
    for (;;) {
      const diagnostics = service.getSemanticDiagnostics(file).filter((d) => d.start !== undefined && INFER_CODES.has(d.code));
      const next = diagnostics.find((d) => !tried.has(`${d.code}:${d.start}`));
      if (!next) break;
      tried.add(`${next.code}:${next.start}`);
      const edits = candidateEdits(file, next);
      if (edits.length === 0) continue;
      const before = contents.get(file)!;
      applyEdits(file, edits);
      const [implicitAfter, otherAfter] = errorCounts(file);
      if (otherAfter <= other && implicitAfter < implicit) {
        implicit = implicitAfter;
        other = otherAfter;
        kept += 1;
        changedFiles.add(file);
        tried.clear();
      } else {
        contents.set(file, before);
        versions.set(file, (versions.get(file) ?? 0) + 1);
      }
    }
    if (kept === 0) break;
  }
}

if (dryRun) {
  for (const file of changedFiles) {
    const original = readFileSync(file, "utf8").split("\n");
    const updated = contents.get(file)!.split("\n");
    console.log(`--- ${file.slice(PORTED.length + 1)}`);
    for (let index = 0; index < Math.max(original.length, updated.length); index++) {
      if (original[index] !== updated[index]) console.log(`  ${index + 1}: ${updated[index] ?? ""}`);
    }
  }
} else {
  for (const file of changedFiles) writeFileSync(file, contents.get(file)!);
}
console.log(`type-ports: ${changedFiles.size} file(s) annotated`);
