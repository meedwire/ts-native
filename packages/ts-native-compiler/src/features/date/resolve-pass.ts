/**
 * Post-lowering pass that rewrites canonical native:date usage to intrinsics.
 */
import ts from "typescript";
import type { IRNode, TopLevelStmt } from "../../ir/nodes.ts";
import { accessorReadObject } from "../../ir/accessor-read.ts";
import { hasNativeModuleType, isNativeModuleType, type SourceTypes } from "../../optimizer/native-typed-receiver.ts";

export const DATE_METHOD_TO_INTRINSIC: Record<string, string> = {
  getTime: "__ntsc_date_get_time",
  valueOf: "__ntsc_date_value_of",
  toISOString: "__ntsc_date_to_iso_string",
  toUTCString: "__ntsc_date_to_utc_string",
  toString: "__ntsc_date_to_string",
  toDateString: "__ntsc_date_to_date_string",
  toTimeString: "__ntsc_date_to_time_string",
  toLocaleString: "__ntsc_date_to_locale_string",
  toLocaleDateString: "__ntsc_date_to_locale_date_string",
  toLocaleTimeString: "__ntsc_date_to_locale_time_string",
  toJSON: "__ntsc_date_to_json",
  getTimezoneOffset: "__ntsc_date_get_timezone_offset",
  getDay: "__ntsc_date_get_day",
  getUTCDay: "__ntsc_date_get_utc_day",
  getUTCFullYear: "__ntsc_date_get_utc_full_year",
  getUTCMonth: "__ntsc_date_get_utc_month",
  getUTCDate: "__ntsc_date_get_utc_date",
  getUTCHours: "__ntsc_date_get_utc_hours",
  getUTCMinutes: "__ntsc_date_get_utc_minutes",
  getUTCSeconds: "__ntsc_date_get_utc_seconds",
  getUTCMilliseconds: "__ntsc_date_get_utc_milliseconds",
  getFullYear: "__ntsc_date_get_full_year",
  getMonth: "__ntsc_date_get_month",
  getDate: "__ntsc_date_get_date",
  getHours: "__ntsc_date_get_hours",
  getMinutes: "__ntsc_date_get_minutes",
  getSeconds: "__ntsc_date_get_seconds",
  getMilliseconds: "__ntsc_date_get_milliseconds",
  setTime: "__ntsc_date_set_time",
  setUTCFullYear: "__ntsc_date_set_utc_full_year",
  setUTCMonth: "__ntsc_date_set_utc_month",
  setUTCDate: "__ntsc_date_set_utc_date",
  setUTCHours: "__ntsc_date_set_utc_hours",
  setUTCMinutes: "__ntsc_date_set_utc_minutes",
  setUTCSeconds: "__ntsc_date_set_utc_seconds",
  setUTCMilliseconds: "__ntsc_date_set_utc_milliseconds",
  setFullYear: "__ntsc_date_set_full_year",
  setMonth: "__ntsc_date_set_month",
  setDate: "__ntsc_date_set_date",
  setHours: "__ntsc_date_set_hours",
  setMinutes: "__ntsc_date_set_minutes",
  setSeconds: "__ntsc_date_set_seconds",
  setMilliseconds: "__ntsc_date_set_milliseconds",
};

const DATE_METHOD_MAX_ARGS: Record<string, number> = {
  setTime: 1,
  setUTCFullYear: 3,
  setUTCMonth: 2,
  setUTCDate: 1,
  setUTCHours: 4,
  setUTCMinutes: 3,
  setUTCSeconds: 2,
  setUTCMilliseconds: 1,
  setFullYear: 3,
  setMonth: 2,
  setDate: 1,
  setHours: 4,
  setMinutes: 3,
  setSeconds: 2,
  setMilliseconds: 1,
};

interface TransformEnv {
  dateConstructorNames: Set<string>;
  dateLikeLocs: Set<string>;
  typed: SourceTypes;
  scopes: Array<Set<string>>;
}

/**
 * A source position alone cannot identify an expression: `s1`,
 * `s1.toISOString()` and `s1.toISOString().length` all start at the same
 * character, so a position-only key let a string length inherit the receiver's
 * Date type. Every key therefore carries the shape of the node it came from.
 */
function irKindCategory(kind: IRNode["kind"]): string | null {
  if (kind === "Identifier") return "id";
  if (kind === "Call") return "call";
  if (kind === "MemberAccess" || kind === "LoadField") {
    return "member";
  }
  if (kind === "Conditional") return "cond";
  if (kind === "NullishCoalescing") return "nullish";
  if (kind === "Assignment") return "assign";
  return null;
}

function unwrapTsExpression(node: ts.Node): ts.Node {
  let current = node;
  while (
    ts.isParenthesizedExpression(current) ||
    ts.isAsExpression(current) ||
    ts.isSatisfiesExpression(current) ||
    ts.isNonNullExpression(current) ||
    ts.isTypeAssertionExpression(current)
  ) {
    current = current.expression;
  }
  return current;
}

function tsKindCategory(node: ts.Node): string | null {
  const inner = unwrapTsExpression(node);
  if (ts.isIdentifier(inner)) return "id";
  if (ts.isCallExpression(inner)) return "call";
  if (ts.isPropertyAccessExpression(inner) || ts.isElementAccessExpression(inner)) {
    return "member";
  }
  if (ts.isConditionalExpression(inner)) return "cond";
  if (
    ts.isBinaryExpression(inner) &&
    inner.operatorToken.kind === ts.SyntaxKind.QuestionQuestionToken
  ) {
    return "nullish";
  }
  if (ts.isBinaryExpression(inner) && inner.operatorToken.kind === ts.SyntaxKind.EqualsToken) {
    return "assign";
  }
  return null;
}

function locKeyForIr(loc: IRNode["loc"] | undefined, category: string): string | null {
  if (!loc?.file) return null;
  return `${category}@${loc.file}:${loc.line}:${loc.column}`;
}

function locKeyForTs(node: ts.Node, category: string): string {
  const source = node.getSourceFile();
  const { line, character } = source.getLineAndCharacterOfPosition(node.getStart(source));
  return `${category}@${source.fileName}:${line + 1}:${character}`;
}

/** Always a date: of `Date | undefined`, an operator must not take the time of `undefined`. */
function isNativeDateType(type: ts.Type): boolean {
  return !type.isUnion() && isNativeModuleType(type, ["Date"], "native:date");
}

/** What a file said to a checker: neither changes, and a program that changes while it runs asks again for all the files of the runtime. */
const locsOfFile = new WeakMap<ts.SourceFile, { readonly checker: ts.TypeChecker; readonly locs: readonly string[] }>();

function dateLikeLocsOf(source: ts.SourceFile, checker: ts.TypeChecker): readonly string[] {
  const known = locsOfFile.get(source);
  if (known?.checker === checker) return known.locs;
  const locs: string[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isExpression(node)) {
      const category = tsKindCategory(node);
      if (category) {
        const type = checker.getTypeAtLocation(node);
        if (isNativeDateType(type)) {
          locs.push(locKeyForTs(node, category));
        }
      }
    }
    ts.forEachChild(node, visit);
  };
  ts.forEachChild(source, visit);
  locsOfFile.set(source, { checker, locs });
  return locs;
}

function collectDateLikeLocs(
  fallbackChecker: ts.TypeChecker,
  sources: readonly ts.SourceFile[],
  checkerByFile?: ReadonlyMap<string, ts.TypeChecker>,
): Set<string> {
  const locs = new Set<string>();
  for (const source of sources) {
    if (source.isDeclarationFile) continue;
    // A runtime module's AST belongs to its own program.
    for (const loc of dateLikeLocsOf(source, checkerByFile?.get(source.fileName) ?? fallbackChecker)) locs.add(loc);
  }
  return locs;
}

function collectDateConstructorNames(sources: readonly ts.SourceFile[]): Set<string> {
  const names = new Set<string>();
  for (const source of sources) {
    if (source.isDeclarationFile) continue;
    ts.forEachChild(source, (node) => {
      if (!ts.isImportDeclaration(node)) return;
      if (!ts.isStringLiteral(node.moduleSpecifier)) return;
      if (node.moduleSpecifier.text !== "native:date") return;
      const named = node.importClause?.namedBindings;
      if (!named || !ts.isNamedImports(named)) return;
      for (const entry of named.elements) {
        const exported = entry.propertyName?.text ?? entry.name.text;
        if (exported === "Date") names.add(entry.name.text);
      }
    });
  }
  return names;
}

function isKnownDateVar(env: TransformEnv, name: string): boolean {
  for (let i = env.scopes.length - 1; i >= 0; i--) {
    if (env.scopes[i]?.has(name)) return true;
  }
  return false;
}

function markDateVar(env: TransformEnv, name: string): void {
  env.scopes[env.scopes.length - 1]?.add(name);
}

function buildDateCtorCall(
  calleeLoc: IRNode["loc"],
  args: IRNode[],
): IRNode {
  if (args.length === 0) {
    return {
      kind: "Call",
      callee: { kind: "Identifier", name: "__ntsc_date_ctor_0", loc: calleeLoc },
      args: [],
      loc: calleeLoc,
    };
  }
  if (args.length === 1) {
    return {
      kind: "Call",
      callee: { kind: "Identifier", name: "__ntsc_date_ctor_1", loc: calleeLoc },
      args: [args[0]!],
      loc: calleeLoc,
    };
  }

  const year = args[0]!;
  const month = args[1]!;
  const day = args[2] ?? { kind: "Literal", value: 1 };
  const hours = args[3] ?? { kind: "Literal", value: 0 };
  const minutes = args[4] ?? { kind: "Literal", value: 0 };
  const seconds = args[5] ?? { kind: "Literal", value: 0 };
  const milliseconds = args[6] ?? { kind: "Literal", value: 0 };
  return {
    kind: "Call",
    callee: { kind: "Identifier", name: "__ntsc_date_ctor_parts", loc: calleeLoc },
    args: [year, month, day, hours, minutes, seconds, milliseconds],
    loc: calleeLoc,
  };
}

function buildDateUtcCall(
  calleeLoc: IRNode["loc"],
  args: IRNode[],
): IRNode {
  const year = args[0] ?? { kind: "Literal", value: 0 };
  const month = args[1] ?? { kind: "Literal", value: 0 };
  const day = args[2] ?? { kind: "Literal", value: 1 };
  const hours = args[3] ?? { kind: "Literal", value: 0 };
  const minutes = args[4] ?? { kind: "Literal", value: 0 };
  const seconds = args[5] ?? { kind: "Literal", value: 0 };
  const milliseconds = args[6] ?? { kind: "Literal", value: 0 };
  return {
    kind: "Call",
    callee: { kind: "Identifier", name: "__ntsc_date_utc", loc: calleeLoc },
    args: [year, month, day, hours, minutes, seconds, milliseconds],
    loc: calleeLoc,
  };
}


function isDateLikeNode(node: IRNode, env: TransformEnv): boolean {
  if (node.kind === "Identifier") {
    if (isKnownDateVar(env, node.name)) return true;
    // Parameters and captures are never declared in a scope this pass walked,
    // so fall back to what the checker typed at that very position.
    const identifierKey = locKeyForIr(node.loc, "id");
    return identifierKey !== null && env.dateLikeLocs.has(identifierKey);
  }
  // An already-lowered intrinsic answers for itself: only the constructors hand
  // back a Date. The location test below cannot settle it, because `d.getTime()`
  // starts at the very character `d` does and would inherit the receiver's key.
  if (
    node.kind === "Call" &&
    node.callee.kind === "Identifier" &&
    node.callee.name.startsWith("__ntsc_date_")
  ) {
    return (
      node.callee.name === "__ntsc_date_ctor_0" ||
      node.callee.name === "__ntsc_date_ctor_1" ||
      node.callee.name === "__ntsc_date_ctor_parts"
    );
  }
  // Only shapes that can evaluate to a Date may answer by position: an operator
  // node starts at the very character its left operand does, so `(a - b)` would
  // otherwise inherit `a`'s key and get coerced a second time.
  // A getter read (`obj.__ntsc_get_x()`) answers as the source's `obj.x` does.
  const category = accessorReadObject(node) !== null ? "member" : irKindCategory(node.kind);
  if (!category) return false;
  const locKey = locKeyForIr(node.loc, category);
  if (locKey && env.dateLikeLocs.has(locKey)) return true;
  if (node.kind !== "Call" || node.callee.kind !== "Identifier") return false;
  return (
    node.callee.name === "__ntsc_date_ctor_0" ||
    node.callee.name === "__ntsc_date_ctor_1" ||
    node.callee.name === "__ntsc_date_ctor_parts"
  );
}

function padDateMethodArgs(
  method: string,
  args: IRNode[],
  loc: IRNode["loc"],
): IRNode[] {
  const maxArgs = DATE_METHOD_MAX_ARGS[method];
  if (!maxArgs || args.length >= maxArgs) return args;
  const padded = args.slice();
  while (padded.length < maxArgs) {
    padded.push({ kind: "UndefinedLiteral", loc });
  }
  return padded;
}

/** What `date.method(args)` is, or nothing for a name that is not a method of a Date. */
export function dateMethodCall(method: string, date: IRNode, args: IRNode[], loc: IRNode["loc"]): IRNode | null {
  const intrinsic = Object.hasOwn(DATE_METHOD_TO_INTRINSIC, method) ? DATE_METHOD_TO_INTRINSIC[method] : undefined;
  return intrinsic === undefined ? null : { kind: "Call", callee: { kind: "Identifier", name: intrinsic, loc }, args: [date, ...padDateMethodArgs(method, args, loc)], loc };
}

function withScope<T>(env: TransformEnv, fn: () => T): T {
  env.scopes.push(new Set());
  try {
    return fn();
  } finally {
    env.scopes.pop();
  }
}

// `a - b`, `a < b` and `+a` take the numeric primitive of a Date; `a + b` and a
// template substitution take the string one, exactly as ToPrimitive does. Without
// this the object itself reached the operator and the program silently computed
// on a heap pointer instead of on a time value.
const DATE_NUMERIC_BINARY_OPS = new Set<string>([
  "sub",
  "mul",
  "div",
  "mod",
  "pow",
  "lt",
  "le",
  "gt",
  "ge",
]);

function coerceDateOperand(
  node: IRNode,
  env: TransformEnv,
  intrinsic: string,
): IRNode {
  if (!isDateLikeNode(node, env)) return node;
  return {
    kind: "Call",
    callee: { kind: "Identifier", name: intrinsic, loc: node.loc },
    args: [node],
    loc: node.loc,
  };
}

function transformNode(node: IRNode, env: TransformEnv): IRNode {
  switch (node.kind) {
    case "Binary": {
      const left = transformNode(node.left, env);
      const right = transformNode(node.right, env);
      if (DATE_NUMERIC_BINARY_OPS.has(node.op)) {
        return {
          ...node,
          left: coerceDateOperand(left, env, "__ntsc_date_value_of"),
          right: coerceDateOperand(right, env, "__ntsc_date_value_of"),
        };
      }
      if (
        node.op === "add" &&
        (isDateLikeNode(left, env) || isDateLikeNode(right, env))
      ) {
        return {
          ...node,
          left: coerceDateOperand(left, env, "__ntsc_date_to_string"),
          right: coerceDateOperand(right, env, "__ntsc_date_to_string"),
        };
      }
      return { ...node, left, right };
    }
    case "Unary": {
      const operand = transformNode(node.operand, env);
      if (node.op === "pos" || node.op === "neg") {
        return {
          ...node,
          operand: coerceDateOperand(operand, env, "__ntsc_date_value_of"),
        };
      }
      return { ...node, operand };
    }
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
        expressions: node.expressions.map((expr) =>
          coerceDateOperand(
            transformNode(expr, env),
            env,
            "__ntsc_date_to_string",
          ),
        ),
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
    case "MemberAccess":
      return {
        ...node,
        object: transformNode(node.object, env),
        property:
          typeof node.property === "string"
            ? node.property
            : transformNode(node.property, env),
      };
    case "Call": {
      const callee = transformNode(node.callee, env);
      const args = node.args.map((arg) => transformNode(arg, env));
      const thisArg = node.thisArg ? transformNode(node.thisArg, env) : undefined;

      if (callee.kind === "Identifier" && env.dateConstructorNames.has(callee.name)) {
        return buildDateCtorCall(node.loc, args);
      }

      if (
        callee.kind === "MemberAccess" &&
        callee.object.kind === "Identifier" &&
        env.dateConstructorNames.has(callee.object.name) &&
        typeof callee.property === "string"
      ) {
        if (callee.property === "now") {
          return {
            kind: "Call",
            callee: { kind: "Identifier", name: "__ntsc_date_now", loc: node.loc },
            args: [],
            loc: node.loc,
          };
        }
        if (callee.property === "parse") {
          return {
            kind: "Call",
            callee: { kind: "Identifier", name: "__ntsc_date_parse", loc: node.loc },
            args,
            loc: node.loc,
          };
        }
        if (callee.property === "UTC") {
          return buildDateUtcCall(node.loc, args);
        }
      }

      if (
        callee.kind === "MemberAccess" &&
        typeof callee.property === "string" &&
        // `row.when?.getTime()`: the value kept for the chain stands for `row.when`.
        (isDateLikeNode(callee.object, env) || hasNativeModuleType(callee.object, env.typed, ["Date"], "native:date"))
      ) {
        const call = dateMethodCall(callee.property, callee.object, args, node.loc);
        if (call !== null) return call;
      }

      return { ...node, callee, args, thisArg };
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
      if (isDateLikeNode(initializer, env)) {
        markDateVar(env, stmt.name);
      }
      return { ...stmt, initializer };
    }
    case "expr": {
      const ir = transformNode(stmt.ir, env);
      if (
        ir.kind === "Assignment" &&
        ir.op === "assign" &&
        ir.target.kind === "Identifier" &&
        isDateLikeNode(ir.value, env)
      ) {
        markDateVar(env, ir.target.name);
      }
      return { ...stmt, ir };
    }
    case "if":
      return {
        ...stmt,
        condition: transformNode(stmt.condition, env),
        then: withScope(env, () =>
          stmt.then.map((child) => transformStatement(child, env))),
        else: stmt.else
          ? withScope(env, () =>
              stmt.else!.map((child) => transformStatement(child, env)))
          : undefined,
      };
    case "for":
      return {
        ...stmt,
        init: withScope(env, () =>
          stmt.init.map((child) => transformStatement(child, env))),
        condition: transformNode(stmt.condition, env),
        update: stmt.update ? transformNode(stmt.update, env) : null,
        body: withScope(env, () =>
          stmt.body.map((child) => transformStatement(child, env))),
      };
    case "forIn":
      return {
        ...stmt,
        object: transformNode(stmt.object, env),
        body: withScope(env, () =>
          stmt.body.map((child) => transformStatement(child, env))),
      };
    case "forOf":
      return {
        ...stmt,
        iterable: transformNode(stmt.iterable, env),
        body: withScope(env, () =>
          stmt.body.map((child) => transformStatement(child, env))),
      };
    case "while":
    case "doWhile":
      return {
        ...stmt,
        condition: transformNode(stmt.condition, env),
        body: withScope(env, () =>
          stmt.body.map((child) => transformStatement(child, env))),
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
                body: withScope(env, () =>
                  clause.body.map((child) => transformStatement(child, env))),
              }
            : {
                ...clause,
                body: withScope(env, () =>
                  clause.body.map((child) => transformStatement(child, env))),
              }),
      };
    case "try":
      return {
        ...stmt,
        tryBody: withScope(env, () =>
          stmt.tryBody.map((child) => transformStatement(child, env))),
        catchClause: stmt.catchClause
          ? {
              ...stmt.catchClause,
              body: withScope(env, () =>
                stmt.catchClause!.body.map((child) => transformStatement(child, env))),
            }
          : undefined,
        finallyBlock: stmt.finallyBlock
          ? withScope(env, () =>
              stmt.finallyBlock!.map((child) => transformStatement(child, env)))
          : undefined,
      };
    case "throw":
      return { ...stmt, expression: transformNode(stmt.expression, env) };
    case "function":
      return withScope(env, () => ({
        ...stmt,
        body: stmt.body.map((child) => transformStatement(child, env)),
      }));
    case "return":
      return { ...stmt, value: stmt.value ? transformNode(stmt.value, env) : undefined };
    case "break":
    case "continue":
      return stmt;
  }
}

export function resolveNativeDatePass(params: {
  statements: TopLevelStmt[];
  checker: ts.TypeChecker;
  checkerByFile?: ReadonlyMap<string, ts.TypeChecker>;
  orderedSources: readonly ts.SourceFile[];
}): TopLevelStmt[] {
  const env: TransformEnv = {
    dateConstructorNames: collectDateConstructorNames(params.orderedSources),
    dateLikeLocs: collectDateLikeLocs(params.checker, params.orderedSources, params.checkerByFile),
    typed: params,
    scopes: [new Set()],
  };
  return params.statements.map((stmt) => transformStatement(stmt, env));
}
