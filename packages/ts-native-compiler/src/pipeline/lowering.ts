/**
 * Lowering pipeline helpers: context creation, capture prepass and source lowering.
 */
import { parseGeneratedSource } from "../ir/source-node.ts";
import { isNamedDeclaration } from "../parser/enum.ts";
import ts from "typescript";
import type { TopLevelStmt } from "../ir/nodes.ts";
import { isCallThisOwner, ntscDeclarationKey, thisBindingOwner, thisCaptureKey, type LoweringContext } from "../parser/lower.ts";
import { moduleLexicalState, takeTemporaries } from "../parser/lexical-scopes.ts";
import { madeClasses, type MadeBefore, runReadyModules, waitingModuleStatements } from "./module-await.ts";
import { jsxExpressionContainsReactiveGetCall } from "./tsx.ts";
import type { Count } from "../progress.ts";

export function createLoweringContext(
  sourceFile: ts.SourceFile,
): LoweringContext {
  return {
    sourceFile,
    hoistedFunctions: [],
    state: {
      nextArrowId: 0,
      nextClassId: 0,
      nextEnvId: 0,
      capturedVars: new Set<string>(),
    },
    scopes: [new Set<string>()],
    lexical: moduleLexicalState(),
    currentClassName: null,
    currentClassThisName: null,
    currentClassSuperName: null,
  };
}

export function collectCapturedVars(params: {
  ctx: LoweringContext;
  orderedSources: readonly ts.SourceFile[];
  checker: ts.TypeChecker;
}): void {
  // `{signal.get()}` in JSX runs in a function of its own (`lowerJsxReactiveExpression`).
  const thunks = new Map<ts.JsxExpression, boolean>();
  const isThunk = (node: ts.JsxExpression): boolean => {
    let thunk = thunks.get(node);
    if (thunk === undefined) thunks.set(node, thunk = node.expression !== undefined && jsxExpressionContainsReactiveGetCall(node.expression));
    return thunk;
  };
  const owningFunction = (node: ts.Node): ts.Node | null => {
    for (let child = node, current: ts.Node | undefined = node.parent; current !== undefined; child = current, current = current.parent) {
      if (ts.isFunctionLike(current) || (ts.isJsxExpression(current) && isThunk(current))) return current;
      // The value of a field and a `static { }` run in functions of the class.
      if (ts.isClassStaticBlockDeclaration(current) || (ts.isPropertyDeclaration(current) && current.initializer === child)) return current;
    }
    return null;
  };
  const binding = (declaration: ts.Declaration): ts.Identifier | null => {
    if (ts.isVariableDeclaration(declaration) || ts.isParameter(declaration) || ts.isBindingElement(declaration)) {
      return ts.isIdentifier(declaration.name) ? declaration.name : null;
    }
    if (isNamedDeclaration(declaration)) return declaration.name ?? null;
    return null;
  };
  // A module-level declaration is a global: every function reads it directly.
  // Anything else at the top level (a `for (let ...)`, a block's `const`, a
  // `catch` variable) is block-scoped and is captured like a function local.
  const isModuleGlobal = (declaration: ts.Declaration): boolean => {
    // A destructured name belongs to the declaration (or parameter) of its pattern.
    while (ts.isBindingElement(declaration)) {
      const pattern = declaration.parent;
      declaration = pattern.parent as ts.Declaration;
    }
    if (ts.isParameter(declaration)) return false;
    if (ts.isVariableDeclaration(declaration)) {
      const list = declaration.parent;
      if (!ts.isVariableDeclarationList(list)) return false;
      const blockScoped = (list.flags & (ts.NodeFlags.Let | ts.NodeFlags.Const | ts.NodeFlags.Using | ts.NodeFlags.AwaitUsing)) !== 0;
      if (!blockScoped) return true;
      return ts.isVariableStatement(list.parent) && ts.isSourceFile(list.parent.parent);
    }
    return declaration.parent !== undefined && ts.isSourceFile(declaration.parent);
  };
  // Nome de propriedade (`obj.nome`) ou de membro declarado nunca resolve para uma
  // variável capturável, e resolver o símbolo dele custa o tipo de `obj`. A exceção é
  // `N.x` de um `namespace` em .ts (a variável `x` do bloco do namespace): com
  // namespace no programa, todo identificador continua sendo consultado.
  const hasNamespace = params.orderedSources.some((sf) => !sf.isDeclarationFile && sf.statements.some(ts.isModuleDeclaration));
  const isMemberName = (node: ts.Identifier): boolean => {
    const parent = node.parent;
    if (ts.isPropertyAccessExpression(parent)) return parent.name === node;
    return (ts.isPropertyAssignment(parent) || ts.isPropertyDeclaration(parent) || ts.isMethodDeclaration(parent) ||
      ts.isPropertySignature(parent) || ts.isMethodSignature(parent) || ts.isGetAccessorDeclaration(parent) ||
      ts.isSetAccessorDeclaration(parent) || ts.isEnumMember(parent)) && parent.name === node;
  };
  const findCaptures = (node: ts.Node): void => {
    // `this` read by an arrow belongs to the function around the arrow.
    if (node.kind === ts.SyntaxKind.ThisKeyword) {
      const owner = thisBindingOwner(node);
      if (owner !== undefined && isCallThisOwner(owner) && owningFunction(node) !== owner) {
        params.ctx.state.capturedVars.add(thisCaptureKey(owner));
      }
    }
    if (ts.isIdentifier(node) && (hasNamespace || !isMemberName(node))) {
      // In `{ value }`, the identifier's ordinary symbol is the new property.
      // The captured binding is the shorthand's value symbol instead.
      const symbol = ts.isShorthandPropertyAssignment(node.parent) && node.parent.name === node
        ? params.checker.getShorthandAssignmentValueSymbol(node.parent)
        : params.checker.getSymbolAtLocation(node);
      const declaration = symbol?.valueDeclaration;
      if (declaration !== undefined) {
        const declaredName = binding(declaration);
        if (declaredName !== null) {
          const referenceOwner = owningFunction(node);
          // A function declaration's name binds in its enclosing scope; the
          // declaration itself is not the owner of that binding.
          const bindingOwner = ts.isFunctionDeclaration(declaration)
            ? owningFunction(declaration)
            : owningFunction(declaredName);
          const capturable = bindingOwner !== null || !isModuleGlobal(declaration);
          if (capturable && referenceOwner !== null && referenceOwner !== bindingOwner &&
            node !== declaredName) {
            params.ctx.state.capturedVars.add(ntscDeclarationKey(declaredName));
          }
        }
      }
    }
    ts.forEachChild(node, findCaptures);
  };

  for (const sf of params.orderedSources) {
    findCaptures(sf);
  }
}

export function lowerProgramSourceStatements(params: {
  ctx: LoweringContext;
  orderedSources: readonly ts.SourceFile[];
  importAliasSourceByFile: Map<string, string>;
  /**
   * Bindings of native imports (`import path from "native:path"` is
   * `const path = __ntsc_path;`): lowered for every module before any module
   * body runs, as ES links every import before evaluating. The top-level scope
   * is flat, so a function of one module can read another module's homonymous
   * binding; bound late, it was still empty when an earlier module's top-level
   * code called that function.
   */
  hoistedAliasSourceByFile?: Map<string, string>;
  lowerStatement: (node: ts.Statement, ctx: LoweringContext) => TopLevelStmt[];
  /** What runs before them: the runtimes and the classes of the built-in errors. */
  earlier: readonly TopLevelStmt[];
  /** `FeatureModule.compiledNames` of all the features. */
  compiled: ReadonlySet<string>;
  count?: Count;
}): TopLevelStmt[] {
  const out: TopLevelStmt[] = [];
  for (const sf of params.orderedSources) {
    const hoisted = params.hoistedAliasSourceByFile?.get(sf.fileName);
    if (!hoisted || hoisted.length === 0) continue;
    const hoistedSf = parseGeneratedSource(`${sf.fileName}.__ntsc_native_import_alias.ts`, hoisted);
    params.ctx.sourceFile = hoistedSf;
    for (const node of hoistedSf.statements) {
      out.push(...params.lowerStatement(node, params.ctx));
    }
  }
  const before: MadeBefore = { classes: new Set(params.ctx.waitingModules === undefined ? [] : madeClasses(params.earlier)), functions: params.ctx.hoistedFunctions, compiled: params.compiled };
  for (const [at, sf] of params.orderedSources.entries()) {
    params.count?.(at, params.orderedSources.length);
    const own: TopLevelStmt[] = [];
    const aliasPrelude = params.importAliasSourceByFile.get(sf.fileName);
    if (aliasPrelude && aliasPrelude.length > 0) {
      const aliasSf = parseGeneratedSource(`${sf.fileName}.__ntsc_import_alias.ts`, aliasPrelude);
      params.ctx.sourceFile = aliasSf;
      for (const node of aliasSf.statements) {
        own.push(...params.lowerStatement(node, params.ctx));
      }
    }
    params.ctx.sourceFile = sf;
    for (const node of sf.statements) {
      const lowered = params.lowerStatement(node, params.ctx);
      own.push(...takeTemporaries(params.ctx.lexical), ...lowered);
    }
    const module = params.ctx.waitingModules?.get(sf.fileName);
    for (const stmt of module === undefined ? own : waitingModuleStatements(module, own, before)) out.push(stmt);
    if (params.ctx.waitingModules === undefined || module !== undefined) continue;
    for (const name of madeClasses(own)) before.classes.add(name);
  }
  if (params.ctx.waitingModules !== undefined) out.push(...runReadyModules(params.ctx.waitingModules.values()));
  out.push(...params.ctx.hoistedFunctions);
  return out;
}
