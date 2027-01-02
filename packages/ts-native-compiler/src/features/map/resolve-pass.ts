/**
 * Post-lowering pass that rewrites canonical native:map usage to intrinsics.
 */
import ts from "typescript";
import type { IRMemberAccess, IRNode, TopLevelStmt } from "../../ir/nodes.ts";
import { NATIVE_TS_MAP_INTRINSICS } from "../ts/catalog.ts";
import { choicesOf, hasNativeModuleType, type SourceTypes } from "../../optimizer/native-typed-receiver.ts";

export const MAP_METHOD_TO_INTRINSIC: Record<string, string> = {
  set: NATIVE_TS_MAP_INTRINSICS.set,
  get: NATIVE_TS_MAP_INTRINSICS.get,
  has: NATIVE_TS_MAP_INTRINSICS.has,
  delete: NATIVE_TS_MAP_INTRINSICS.delete,
  clear: NATIVE_TS_MAP_INTRINSICS.clear,
  keys: NATIVE_TS_MAP_INTRINSICS.keys,
  values: NATIVE_TS_MAP_INTRINSICS.values,
  entries: NATIVE_TS_MAP_INTRINSICS.entries,
  forEach: NATIVE_TS_MAP_INTRINSICS.forEach,
};

/** What `map.method(args)` is, or nothing for a name that is not a method of a Map. */
export function mapMethodCall(method: string, map: IRNode, args: IRNode[], loc: IRNode["loc"]): IRNode | null {
  const intrinsic = Object.hasOwn(MAP_METHOD_TO_INTRINSIC, method) ? MAP_METHOD_TO_INTRINSIC[method] : undefined;
  return intrinsic === undefined ? null : { kind: "Call", callee: { kind: "Identifier", name: intrinsic, loc }, args: [map, ...args], loc };
}

interface TransformEnv {
  mapConstructorNames: Set<string>;
  scopes: Array<Set<string>>;
  /** The source expression at an IR loc and its checker: a receiver whose type is native:map's Map. */
  typed: SourceTypes | null;
}

function collectMapConstructorNames(sources: readonly ts.SourceFile[]): Set<string> {
  const names = new Set<string>();
  for (const source of sources) {
    if (source.isDeclarationFile) continue;
    ts.forEachChild(source, (node) => {
      if (!ts.isImportDeclaration(node)) return;
      if (!ts.isStringLiteral(node.moduleSpecifier)) return;
      if (node.moduleSpecifier.text !== "native:map") return;
      const named = node.importClause?.namedBindings;
      if (!named || !ts.isNamedImports(named)) return;
      for (const entry of named.elements) {
        const exported = entry.propertyName?.text ?? entry.name.text;
        if (exported === "Map") names.add(entry.name.text);
      }
    });
  }
  return names;
}

function isKnownMapVar(env: TransformEnv, name: string): boolean {
  for (let i = env.scopes.length - 1; i >= 0; i--) {
    if (env.scopes[i]?.has(name)) return true;
  }
  return false;
}

function markMapVar(env: TransformEnv, name: string): void {
  env.scopes[env.scopes.length - 1]?.add(name);
}

function isMapLikeNode(node: IRNode, env: TransformEnv): boolean {
  if (hasNativeModuleType(node, env.typed, ["Map"], "native:map")) return true;
  const choices = choicesOf(node);
  if (choices.length > 0) return choices.every((choice) => isMapLikeNode(choice, env));
  if (node.kind === "Identifier") {
    return isKnownMapVar(env, node.name);
  }
  if (node.kind !== "Call" || node.callee.kind !== "Identifier") {
    return false;
  }
  if (node.callee.name === NATIVE_TS_MAP_INTRINSICS.newMap) return true;
  if (node.callee.name === NATIVE_TS_MAP_INTRINSICS.set) return true;
  return env.mapConstructorNames.has(node.callee.name);
}

function transformNode(node: IRNode, env: TransformEnv): IRNode {
  switch (node.kind) {
    case "Binary":
      return {
        ...node,
        left: transformNode(node.left, env),
        right: transformNode(node.right, env),
      };
    case "Unary":
      return {
        ...node,
        operand: transformNode(node.operand, env),
      };
    case "Conditional":
      return {
        ...node,
        condition: transformNode(node.condition, env),
        consequent: transformNode(node.consequent, env),
        alternate: transformNode(node.alternate, env),
      };
    case "NullishCoalescing":
      return {
        ...node,
        left: transformNode(node.left, env),
        right: transformNode(node.right, env),
      };
    case "TemplateLiteral":
      return {
        ...node,
        expressions: node.expressions.map((expr) => transformNode(expr, env)),
      };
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
      return {
        ...node,
        elements: node.elements.map((element) => transformNode(element, env)),
      };
    case "Closure":
      return {
        ...node,
        environment: transformNode(node.environment, env),
      };
    case "AwaitExpression":
      return { ...node, operand: transformNode(node.operand, env) };
    case "MemberAccess": {
      const object = transformNode(node.object, env);
      const property =
        typeof node.property === "string"
          ? node.property
          : transformNode(node.property, env);
      if (property === "size" && isMapLikeNode(object, env)) {
        return {
          kind: "Call",
          callee: { kind: "Identifier", name: NATIVE_TS_MAP_INTRINSICS.size, loc: node.loc },
          args: [object],
          loc: node.loc,
        };
      }
      return {
        ...node,
        object,
        property,
      };
    }
    case "Call": {
      const callee = transformNode(node.callee, env);
      const args = node.args.map((arg) => transformNode(arg, env));
      if (callee.kind === "Identifier" && env.mapConstructorNames.has(callee.name)) {
        const ctorArgs =
          args.length > 0
            ? args
            : [{ kind: "UndefinedLiteral", loc: node.loc } as IRNode];
        return {
          kind: "Call",
          callee: { kind: "Identifier", name: NATIVE_TS_MAP_INTRINSICS.newMap, loc: node.loc },
          args: ctorArgs,
          loc: node.loc,
        };
      }
      // `iterator.next()` on a Map iterator (keys/values/entries/[Symbol.iterator]).
      if (
        callee.kind === "MemberAccess" &&
        callee.property === "next" &&
        args.length === 0 &&
        hasNativeModuleType(callee.object, env.typed, ["NativeMapIterator"], "native:map")
      ) {
        return {
          kind: "Call",
          callee: { kind: "Identifier", name: NATIVE_TS_MAP_INTRINSICS.iterNext, loc: node.loc },
          args: [callee.object],
          loc: node.loc,
        };
      }
      if (
        callee.kind === "MemberAccess" &&
        typeof callee.property === "string" &&
        isMapLikeNode(callee.object, env)
      ) {
        const call = mapMethodCall(callee.property, callee.object, args, node.loc);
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
            : ({
                ...node.target,
                object: transformNode(node.target.object, env),
                property:
                  typeof node.target.property === "string"
                    ? node.target.property
                    : transformNode(node.target.property, env),
              } satisfies IRMemberAccess),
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
      return {
        ...node,
        object: transformNode(node.object, env),
      };
    case "StoreField":
      return {
        ...node,
        object: transformNode(node.object, env),
        value: transformNode(node.value, env),
      };
    case "CheckPresence":
    case "SetPresence":
    case "ClearPresence":
      return {
        ...node,
        object: transformNode(node.object, env),
      };
    default:
      return node;
  }
}

function transformStatement(stmt: TopLevelStmt, env: TransformEnv): TopLevelStmt {
  switch (stmt.kind) {
    case "decl": {
      const initializer = transformNode(stmt.initializer, env);
      if (isMapLikeNode(initializer, env)) {
        markMapVar(env, stmt.name);
      }
      return {
        ...stmt,
        initializer,
      };
    }
    case "expr": {
      const ir = transformNode(stmt.ir, env);
      if (
        ir.kind === "Assignment" &&
        ir.op === "assign" &&
        ir.target.kind === "Identifier" &&
        isMapLikeNode(ir.value, env)
      ) {
        markMapVar(env, ir.target.name);
      }
      return {
        ...stmt,
        ir,
      };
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
      const rewrittenIterable = isMapLikeNode(iterable, env)
        ? ({
            kind: "Call",
            callee: { kind: "Identifier", name: NATIVE_TS_MAP_INTRINSICS.entries, loc: stmt.loc },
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
      return {
        ...stmt,
        expression: transformNode(stmt.expression, env),
      };
    case "function": {
      env.scopes.push(new Set());
      const body = stmt.body.map((child) => transformStatement(child, env));
      env.scopes.pop();
      return {
        ...stmt,
        body,
      };
    }
    case "return":
      return {
        ...stmt,
        value: stmt.value ? transformNode(stmt.value, env) : undefined,
      };
    case "break":
    case "continue":
      return stmt;
  }
}

export function resolveNativeMapPass(params: {
  statements: TopLevelStmt[];
  checker: ts.TypeChecker;
  checkerByFile?: ReadonlyMap<string, ts.TypeChecker>;
  orderedSources: readonly ts.SourceFile[];
}): TopLevelStmt[] {
  const mapConstructorNames = collectMapConstructorNames(params.orderedSources);
  const env: TransformEnv = {
    mapConstructorNames,
    scopes: [new Set()],
    typed: mapConstructorNames.size > 0 ? { checker: params.checker, checkerByFile: params.checkerByFile } : null,
  };
  return params.statements.map((stmt) => transformStatement(stmt, env));
}
