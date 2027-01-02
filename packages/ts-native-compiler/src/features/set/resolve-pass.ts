/**
 * Post-lowering pass that rewrites canonical native:set usage to intrinsics.
 */
import ts from "typescript";
import type { IRNode, TopLevelStmt } from "../../ir/nodes.ts";
import { NATIVE_TS_SET_INTRINSICS } from "../ts/catalog.ts";
import { choicesOf, hasNativeModuleType, type SourceTypes } from "../../optimizer/native-typed-receiver.ts";

export const SET_METHOD_TO_INTRINSIC: Record<string, string> = {
  add: NATIVE_TS_SET_INTRINSICS.add,
  has: NATIVE_TS_SET_INTRINSICS.has,
  delete: NATIVE_TS_SET_INTRINSICS.delete,
  clear: NATIVE_TS_SET_INTRINSICS.clear,
  keys: NATIVE_TS_SET_INTRINSICS.keys,
  values: NATIVE_TS_SET_INTRINSICS.values,
  entries: NATIVE_TS_SET_INTRINSICS.entries,
  forEach: NATIVE_TS_SET_INTRINSICS.forEach,
  union: NATIVE_TS_SET_INTRINSICS.union,
  intersection: NATIVE_TS_SET_INTRINSICS.intersection,
  difference: NATIVE_TS_SET_INTRINSICS.difference,
  symmetricDifference: NATIVE_TS_SET_INTRINSICS.symmetricDifference,
  isSubsetOf: NATIVE_TS_SET_INTRINSICS.isSubsetOf,
  isSupersetOf: NATIVE_TS_SET_INTRINSICS.isSupersetOf,
  isDisjointFrom: NATIVE_TS_SET_INTRINSICS.isDisjointFrom,
};

/** What `set.method(args)` is, or nothing for a name that is not a method of a Set. */
export function setMethodCall(method: string, set: IRNode, args: IRNode[], loc: IRNode["loc"]): IRNode | null {
  const intrinsic = Object.hasOwn(SET_METHOD_TO_INTRINSIC, method) ? SET_METHOD_TO_INTRINSIC[method] : undefined;
  return intrinsic === undefined ? null : { kind: "Call", callee: { kind: "Identifier", name: intrinsic, loc }, args: [set, ...args], loc };
}

interface TransformEnv {
  setConstructorNames: Set<string>;
  scopes: Array<Set<string>>;
  /** Source expressions by IR loc: a receiver typed as native:set's Set or its iterator. */
  typed: SourceTypes | null;
}

function collectSetConstructorNames(sources: readonly ts.SourceFile[]): Set<string> {
  const names = new Set<string>();
  for (const source of sources) {
    if (source.isDeclarationFile) continue;
    ts.forEachChild(source, (node) => {
      if (!ts.isImportDeclaration(node)) return;
      if (!ts.isStringLiteral(node.moduleSpecifier)) return;
      if (node.moduleSpecifier.text !== "native:set") return;
      const named = node.importClause?.namedBindings;
      if (!named || !ts.isNamedImports(named)) return;
      for (const entry of named.elements) {
        const exported = entry.propertyName?.text ?? entry.name.text;
        if (exported === "Set") names.add(entry.name.text);
      }
    });
  }
  return names;
}

function isKnownSetVar(env: TransformEnv, name: string): boolean {
  for (let i = env.scopes.length - 1; i >= 0; i--) {
    if (env.scopes[i]?.has(name)) return true;
  }
  return false;
}

function markSetVar(env: TransformEnv, name: string): void {
  env.scopes[env.scopes.length - 1]?.add(name);
}

function isSetLikeNode(node: IRNode, env: TransformEnv): boolean {
  if (hasNativeModuleType(node, env.typed, ["Set"], "native:set")) return true;
  const choices = choicesOf(node);
  if (choices.length > 0) return choices.every((choice) => isSetLikeNode(choice, env));
  if (node.kind === "Identifier") {
    return isKnownSetVar(env, node.name);
  }
  if (node.kind !== "Call" || node.callee.kind !== "Identifier") {
    return false;
  }
  if (node.callee.name === NATIVE_TS_SET_INTRINSICS.newSet) return true;
  if (node.callee.name === NATIVE_TS_SET_INTRINSICS.add) return true;
  return env.setConstructorNames.has(node.callee.name);
}

function transformNode(node: IRNode, env: TransformEnv): IRNode {
  switch (node.kind) {
    case "Binary":
      return { ...node, left: transformNode(node.left, env), right: transformNode(node.right, env) };
    case "Unary":
      return { ...node, operand: transformNode(node.operand, env) };
    case "Conditional":
      return {
        ...node,
        condition: transformNode(node.condition, env),
        consequent: transformNode(node.consequent, env),
        alternate: transformNode(node.alternate, env),
      };
    case "NullishCoalescing":
      return { ...node, left: transformNode(node.left, env), right: transformNode(node.right, env) };
    case "TemplateLiteral":
      return { ...node, expressions: node.expressions.map((expr) => transformNode(expr, env)) };
    case "TaggedTemplate":
      return {
        ...node,
        tag: transformNode(node.tag, env),
        expressions: node.expressions.map((expr) => transformNode(expr, env)),
      };
    case "ObjectLiteral":
      return {
        ...node,
        properties: node.properties.map((property) => ({
          key: property.key,
          value: transformNode(property.value, env),
        })),
      };
    case "ArrayLiteral":
      return { ...node, elements: node.elements.map((element) => transformNode(element, env)) };
    case "Closure":
      return { ...node, environment: transformNode(node.environment, env) };
    case "AwaitExpression":
      return { ...node, operand: transformNode(node.operand, env) };
    case "MemberAccess": {
      const object = transformNode(node.object, env);
      const property =
        typeof node.property === "string"
          ? node.property
          : transformNode(node.property, env);
      if (typeof property === "string" && property === "size" && isSetLikeNode(object, env)) {
        return {
          kind: "Call",
          callee: { kind: "Identifier", name: NATIVE_TS_SET_INTRINSICS.size, loc: node.loc },
          args: [object],
          loc: node.loc,
        };
      }
      return { ...node, object, property };
    }
    case "Call": {
      const callee = transformNode(node.callee, env);
      const args = node.args.map((arg) => transformNode(arg, env));
      if (callee.kind === "Identifier" && env.setConstructorNames.has(callee.name)) {
        const ctorArgs =
          args.length > 0
            ? args
            : [{ kind: "UndefinedLiteral", loc: node.loc } as IRNode];
        return {
          kind: "Call",
          callee: { kind: "Identifier", name: NATIVE_TS_SET_INTRINSICS.newSet, loc: node.loc },
          args: ctorArgs,
          loc: node.loc,
        };
      }
      // `iterator.next()` on a Set iterator (keys/values/entries/[Symbol.iterator]).
      if (
        callee.kind === "MemberAccess" &&
        callee.property === "next" &&
        args.length === 0 &&
        hasNativeModuleType(callee.object, env.typed, ["NativeSetIterator"], "native:set")
      ) {
        return {
          kind: "Call",
          callee: { kind: "Identifier", name: NATIVE_TS_SET_INTRINSICS.iterNext, loc: node.loc },
          args: [callee.object],
          loc: node.loc,
        };
      }
      if (
        callee.kind === "MemberAccess" &&
        typeof callee.property === "string" &&
        isSetLikeNode(callee.object, env)
      ) {
        const call = setMethodCall(callee.property, callee.object, args, node.loc);
        if (call !== null) return call;
      }
      return {
        ...node,
        callee,
        args,
        thisArg: node.thisArg ? transformNode(node.thisArg, env) : undefined,
      };
    }
    case "Assignment":
      return {
        ...node,
        target:
          node.target.kind === "Identifier"
            ? node.target
            : {
                ...node.target,
                object: transformNode(node.target.object, env),
                property:
                  typeof node.target.property === "string"
                    ? node.target.property
                    : transformNode(node.target.property, env),
              },
        value: transformNode(node.value, env),
      };
    case "PrefixIncDec":
    case "PostfixIncDec":
      if (node.target.kind !== "MemberAccess") return node;
      return {
        ...node,
        target: {
          ...node.target,
          object: transformNode(node.target.object, env),
          property:
            typeof node.target.property === "string"
              ? node.target.property
              : transformNode(node.target.property, env),
        },
      };
    case "LoadField":
      return { ...node, object: transformNode(node.object, env) };
    case "StoreField":
      return {
        ...node,
        object: transformNode(node.object, env),
        value: transformNode(node.value, env),
      };
    case "CheckPresence":
    case "SetPresence":
    case "ClearPresence":
      return { ...node, object: transformNode(node.object, env) };
    default:
      return node;
  }
}

function transformStatement(stmt: TopLevelStmt, env: TransformEnv): TopLevelStmt {
  switch (stmt.kind) {
    case "decl": {
      const initializer = transformNode(stmt.initializer, env);
      if (isSetLikeNode(initializer, env)) {
        markSetVar(env, stmt.name);
      }
      return { ...stmt, initializer };
    }
    case "expr": {
      const ir = transformNode(stmt.ir, env);
      if (
        ir.kind === "Assignment" &&
        ir.op === "assign" &&
        ir.target.kind === "Identifier" &&
        isSetLikeNode(ir.value, env)
      ) {
        markSetVar(env, ir.target.name);
      }
      return { ...stmt, ir };
    }
    case "if":
      return {
        ...stmt,
        condition: transformNode(stmt.condition, env),
        then: stmt.then.map((child) => transformStatement(child, env)),
        else: stmt.else?.map((child) => transformStatement(child, env)),
      };
    case "for":
      return {
        ...stmt,
        init: stmt.init.map((child) => transformStatement(child, env)),
        condition: transformNode(stmt.condition, env),
        update: stmt.update ? transformNode(stmt.update, env) : null,
        body: stmt.body.map((child) => transformStatement(child, env)),
      };
    case "forIn":
      return {
        ...stmt,
        object: transformNode(stmt.object, env),
        body: stmt.body.map((child) => transformStatement(child, env)),
      };
    case "forOf": {
      const iterable = transformNode(stmt.iterable, env);
      const rewrittenIterable = isSetLikeNode(iterable, env)
        ? ({
            kind: "Call",
            callee: { kind: "Identifier", name: NATIVE_TS_SET_INTRINSICS.values, loc: stmt.loc },
            args: [iterable],
            loc: stmt.loc,
          } as IRNode)
        : iterable;
      return {
        ...stmt,
        iterable: rewrittenIterable,
        body: stmt.body.map((child) => transformStatement(child, env)),
      };
    }
    case "while":
    case "doWhile":
      return {
        ...stmt,
        condition: transformNode(stmt.condition, env),
        body: stmt.body.map((child) => transformStatement(child, env)),
      };
    case "switch":
      return {
        ...stmt,
        discriminant: transformNode(stmt.discriminant, env),
        clauses: stmt.clauses.map((clause) =>
          clause.type === "case"
            ? {
                ...clause,
                value: transformNode(clause.value, env),
                body: clause.body.map((child) => transformStatement(child, env)),
              }
            : {
                ...clause,
                body: clause.body.map((child) => transformStatement(child, env)),
              }
        ),
      };
    case "try":
      return {
        ...stmt,
        tryBody: stmt.tryBody.map((child) => transformStatement(child, env)),
        catchClause: stmt.catchClause
          ? {
              ...stmt.catchClause,
              body: stmt.catchClause.body.map((child) => transformStatement(child, env)),
            }
          : undefined,
        finallyBlock: stmt.finallyBlock?.map((child) => transformStatement(child, env)),
      };
    case "throw":
      return { ...stmt, expression: transformNode(stmt.expression, env) };
    case "function": {
      env.scopes.push(new Set());
      const body = stmt.body.map((child) => transformStatement(child, env));
      env.scopes.pop();
      return { ...stmt, body };
    }
    case "return":
      return { ...stmt, value: stmt.value ? transformNode(stmt.value, env) : undefined };
    case "break":
    case "continue":
      return stmt;
  }
}

export function resolveNativeSetPass(params: {
  statements: TopLevelStmt[];
  checker: ts.TypeChecker;
  checkerByFile?: ReadonlyMap<string, ts.TypeChecker>;
  orderedSources: readonly ts.SourceFile[];
}): TopLevelStmt[] {
  const setConstructorNames = collectSetConstructorNames(params.orderedSources);
  const env: TransformEnv = {
    setConstructorNames,
    scopes: [new Set()],
    typed: setConstructorNames.size > 0 ? { checker: params.checker, checkerByFile: params.checkerByFile } : null,
  };
  return params.statements.map((stmt) => transformStatement(stmt, env));
}
