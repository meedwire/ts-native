/**
 * Post-lowering pass that rewrites canonical array method calls to intrinsics.
 *
 * Detects arr.push(x) / arr.pop() / arr.splice(start, count, ...items) on values whose TypeScript type is an array
 * and rewrites them to __ntsc_array_push_native / __ntsc_array_pop_native so
 * the emitter can expand them inline without generic property-call dispatch.
 *
 * See ./README.md for contracts and maintenance rules.
 * Carries proven array receiver facts to reads and assignment/update targets.
 * Does not touch non-array call sites.
 */
import { ARRAY_METHOD_TO_RUNTIME } from "./methods.ts";
import ts from "typescript";
import type { IRNode, TopLevelStmt } from "../../ir/nodes.ts";
import { NATIVE_TS_ARRAY_INTRINSICS } from "../ts/catalog.ts";
import { typeIs } from "../../parser/type-is.ts";
import { memberSourceOf, type AstMember } from "../../optimizer/member-source.ts";
import { assignedToPattern, isBuiltinSetConstructor, nodeIsStringIterable, nodeMayBeString } from "../../parser/string-iterable.ts";

const ARRAY_METHOD_TO_INTRINSIC: Record<string, string> = {
  push: NATIVE_TS_ARRAY_INTRINSICS.pushNative,
  pop: NATIVE_TS_ARRAY_INTRINSICS.popNative,
  splice: NATIVE_TS_ARRAY_INTRINSICS.spliceNative,
};

/** `xs.splice(...change)`: the native splice reads a fixed argument list. */
const ARRAY_SPLICE_LIST_RUNTIME = "__ntsc_array_splice_list";
const ARRAY_APPEND_RUNTIME = "__ntsc_array_append";
/** `xs.push(...items)`: one run-time list, appended. */
const ARRAY_PUSH_ALL_RUNTIME = "__ntsc_array_push_all";

/** The program calls an Array.prototype method of the runtime, or `push(...xs)`. */
export function sourceUsesArrayRuntime(sourceFile: ts.SourceFile, checker: ts.TypeChecker): boolean {
  let found = false;
  const visit = (node: ts.Node): void => {
    if (found) return;
    // The rest element of an array pattern is a `slice` of the source.
    if ((ts.isArrayBindingPattern(node) && node.elements.some((element) => ts.isBindingElement(element) && element.dotDotDotToken)) ||
      (ts.isArrayLiteralExpression(node) && ts.isBinaryExpression(node.parent) && node.parent.left === node &&
        node.elements.some((element) => ts.isSpreadElement(element)))) {
      found = true;
      return;
    }
    // A string taken as a value by code point (`const [a] = s`, `new Set(s)`) goes through `__ntsc_string_code_points`;
    // `for (ch of s)` is an inline loop in the lowering and needs no runtime.
    if ((ts.isArrayBindingPattern(node) && nodeIsStringIterable(checker, node)) ||
      (ts.isNewExpression(node) && isBuiltinSetConstructor(checker, node.expression) &&
        node.arguments?.[0] !== undefined && nodeIsStringIterable(checker, node.arguments[0]))) {
      found = true;
      return;
    }
    // The same for what may be a string or not, a `for...of` of it included, and for `[a, b] = s`.
    const assigned = ts.isArrayLiteralExpression(node) ? assignedToPattern(node) : null;
    const walked = assigned ?? (ts.isForOfStatement(node) || ts.isSpreadElement(node) ? node.expression : ts.isArrayBindingPattern(node) ? node : null);
    if (walked !== null && (nodeMayBeString(checker, walked) || (assigned !== null && nodeIsStringIterable(checker, assigned)))) {
      found = true;
      return;
    }
    if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)) {
      const name = node.expression.name.text;
      // `Math.max(...xs)` / `Math.min(...xs)`: the list fold of the array runtime.
      if ((name === "max" || name === "min") && ts.isIdentifier(node.expression.expression) && node.expression.expression.text === "Math" &&
        node.arguments.some((arg) => ts.isSpreadElement(arg))) {
        found = true;
        return;
      }
      // `Array.from(...)` / `Array.of(...)`: statics of the array runtime.
      if ((name === "from" || name === "of") && ts.isIdentifier(node.expression.expression) && node.expression.expression.text === "Array") {
        found = true;
        return;
      }
      const runtimeMethod = Object.prototype.hasOwnProperty.call(ARRAY_METHOD_TO_RUNTIME, name);
      // `push(...xs)` and `push(a, b)` both lower to the runtime's push-all.
      const spread = node.arguments.some((arg) => ts.isSpreadElement(arg));
      const spreadPush = (name === "push" && (node.arguments.length > 1 || spread)) || (name === "splice" && spread);
      if ((runtimeMethod || spreadPush) && isArrayLikeType(checker, checker.getNonNullableType(checker.getTypeAtLocation(node.expression.expression)))) {
        found = true;
        return;
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  return found;
}

interface ArraySourceLookup {
  checkerByFile?: ReadonlyMap<string, ts.TypeChecker>;
}

function isArrayLikeType(checker: ts.TypeChecker, type: ts.Type): boolean {
  // An interface that extends Array (RegExpMatchArray, RegExpExecArray) is an array too.
  // Not the strings of a tagged template: an object with indices, `length` and `raw` (strict/unfaithful-syntax.ts).
  return typeIs(type, (part) => checker.isArrayType(part) || checker.isTupleType(part) ||
    (part.isClassOrInterface() && part.symbol.name !== "TemplateStringsArray" && checker.getBaseTypes(part).some((base) => isArrayLikeType(checker, base))));
}

function getArrayPropertyName(astNode: AstMember): string | null {
  if (ts.isPropertyAccessExpression(astNode)) return astNode.name.text;
  const arg = astNode.argumentExpression;
  if (!arg || !ts.isStringLiteralLike(arg)) return null;
  return arg.text;
}

function resolveArrayMember(
  checker: ts.TypeChecker,
  lookup: ArraySourceLookup,
  node: Extract<IRNode, { kind: "MemberAccess" }>,
): { object: ts.Expression; property: string } | null {
  const astNode = memberSourceOf(node);
  if (!astNode) return null;
  const property = getArrayPropertyName(astNode);
  if (!property) return null;
  const object = astNode.expression;
  const owner = lookup.checkerByFile?.get(astNode.getSourceFile().fileName) ?? checker;
  if (!isArrayLikeType(owner, owner.getNonNullableType(owner.getTypeAtLocation(object)))) return null;
  return { object, property };
}

/** `Array` in `Array.isArray` resolves to the lib's global constructor. */
function isGlobalArrayConstructor(
  checker: ts.TypeChecker,
  lookup: ArraySourceLookup,
  node: Extract<IRNode, { kind: "MemberAccess" }>,
): boolean {
  const astNode = memberSourceOf(node);
  if (!astNode) return false;
  const owner = lookup.checkerByFile?.get(astNode.getSourceFile().fileName) ?? checker;
  const declaration = owner.getSymbolAtLocation(astNode.expression)?.declarations?.[0];
  return declaration !== undefined && declaration.getSourceFile().isDeclarationFile;
}

function transformMemberAccess(
  checker: ts.TypeChecker,
  lookup: ArraySourceLookup,
  node: Extract<IRNode, { kind: "MemberAccess" }>,
): Extract<IRNode, { kind: "MemberAccess" }> {
  const resolved = resolveArrayMember(checker, lookup, node);
  return {
    ...node,
    object: transformNode(checker, lookup, node.object),
    property: typeof node.property === "string"
      ? node.property
      : transformNode(checker, lookup, node.property),
    receiverType: resolved ? "array" : node.receiverType,
  };
}

function transformNode(
  checker: ts.TypeChecker,
  lookup: ArraySourceLookup,
  node: IRNode,
): IRNode {
  switch (node.kind) {
    case "Binary":
      return {
        ...node,
        left: transformNode(checker, lookup, node.left),
        right: transformNode(checker, lookup, node.right),
      };
    case "Unary":
      return { ...node, operand: transformNode(checker, lookup, node.operand) };
    case "Conditional":
      return {
        ...node,
        condition: transformNode(checker, lookup, node.condition),
        consequent: transformNode(checker, lookup, node.consequent),
        alternate: transformNode(checker, lookup, node.alternate),
      };
    case "NullishCoalescing":
      return {
        ...node,
        left: transformNode(checker, lookup, node.left),
        right: transformNode(checker, lookup, node.right),
      };
    case "TemplateLiteral":
      return {
        ...node,
        expressions: node.expressions.map((e) => transformNode(checker, lookup, e)),
      };
    case "TaggedTemplate":
      return {
        ...node,
        tag: transformNode(checker, lookup, node.tag),
        expressions: node.expressions.map((e) => transformNode(checker, lookup, e)),
      };
    case "ObjectLiteral":
      return {
        ...node,
        properties: node.properties.map((p) => ({
          key: p.key,
          value: transformNode(checker, lookup, p.value),
        })),
      };
    case "ArrayLiteral":
      return { ...node, elements: node.elements.map((e) => transformNode(checker, lookup, e)) };
    case "Closure":
      return { ...node, environment: transformNode(checker, lookup, node.environment) };
    case "AwaitExpression":
      return { ...node, operand: transformNode(checker, lookup, node.operand) };
    case "MemberAccess":
      return transformMemberAccess(checker, lookup, node);
    case "Call": {
      const callee = transformNode(checker, lookup, node.callee);
      const args = node.args.map((a) => transformNode(checker, lookup, a));
      // `Array.isArray(x)` (the global, not a local named Array).
      if (
        callee.kind === "MemberAccess" && callee.property === "isArray" && callee.object.kind === "Identifier" &&
        callee.object.name === "Array" && isGlobalArrayConstructor(checker, lookup, callee) && args.length === 1 &&
        !node.spreadArgs
      ) {
        return {
          kind: "Call",
          callee: { kind: "Identifier", name: NATIVE_TS_ARRAY_INTRINSICS.isArray, loc: node.loc },
          args,
          loc: node.loc,
        };
      }
      // `Array.from(items, map?)` / `Array.of(...items)`: the array runtime's.
      if (
        callee.kind === "MemberAccess" && (callee.property === "from" || callee.property === "of") &&
        callee.object.kind === "Identifier" && callee.object.name === "Array" &&
        isGlobalArrayConstructor(checker, lookup, callee) && !node.spreadArgs
      ) {
        return {
          kind: "Call",
          callee: { kind: "Identifier", name: callee.property === "from" ? "__ntsc_array_from" : "__ntsc_array_of", loc: node.loc },
          args,
          loc: node.loc,
        };
      }
      if (callee.kind === "MemberAccess" && !node.explicitThis) {
        const resolved = resolveArrayMember(
          checker,
          lookup,
          callee,
        );
        const own = (table: Record<string, string>): string | undefined =>
          resolved && Object.prototype.hasOwnProperty.call(table, resolved.property) ? table[resolved.property] : undefined;
        if (resolved) {
          if (node.spreadArgs) {
            const whole = resolved.property === "push" ? ARRAY_PUSH_ALL_RUNTIME : resolved.property === "splice" ? ARRAY_SPLICE_LIST_RUNTIME : null;
            if (whole !== null) {
              return {
                kind: "Call",
                callee: { kind: "Identifier", name: whole, loc: node.loc },
                args: [callee.object, ...args],
                loc: node.loc,
              };
            }
            // The other methods take the array and then the list, as one list of arguments.
            const target = own(ARRAY_METHOD_TO_RUNTIME);
            if (target) {
              const receiver: IRNode = { kind: "ArrayLiteral", elements: [callee.object], loc: node.loc };
              return {
                kind: "Call",
                callee: { kind: "Identifier", name: target, loc: node.loc },
                args: [{ kind: "Call", callee: { kind: "Identifier", name: ARRAY_APPEND_RUNTIME, loc: node.loc }, args: [receiver, ...args], loc: node.loc }],
                spreadArgs: true,
                loc: node.loc,
              };
            }
          } else {
            // `xs.push(a, b, c)` appends every argument, in order, and returns the new
            // length. The native push intrinsic reads one value, so the others were
            // dropped without a diagnostic. The list form is the one `xs.push(...items)`
            // already uses.
            if (resolved.property === "push" && args.length > 1) {
              return {
                kind: "Call",
                callee: { kind: "Identifier", name: ARRAY_PUSH_ALL_RUNTIME, loc: node.loc },
                args: [callee.object, { kind: "ArrayLiteral", elements: args, loc: node.loc }],
                loc: node.loc,
              };
            }
            const target = own(ARRAY_METHOD_TO_INTRINSIC) ?? own(ARRAY_METHOD_TO_RUNTIME);
            if (target) {
              return {
                kind: "Call",
                callee: { kind: "Identifier", name: target, loc: node.loc },
                args: [callee.object, ...args],
                loc: node.loc,
              };
            }
          }
        }
      }
      return {
        ...node,
        callee,
        args,
        thisArg: node.thisArg ? transformNode(checker, lookup, node.thisArg) : undefined,
      };
    }
    case "Assignment":
      return {
        ...node,
        target: node.target.kind === "Identifier"
          ? node.target
          : transformMemberAccess(checker, lookup, node.target),
        value: transformNode(checker, lookup, node.value),
      };
    case "PrefixIncDec":
    case "PostfixIncDec":
      if (node.target.kind !== "MemberAccess") return node;
      return { ...node, target: transformMemberAccess(checker, lookup, node.target) };
    case "LoadField":
      return { ...node, object: transformNode(checker, lookup, node.object) };
    case "StoreField":
      return {
        ...node,
        object: transformNode(checker, lookup, node.object),
        value: transformNode(checker, lookup, node.value),
      };
    case "CheckPresence":
    case "SetPresence":
    case "ClearPresence":
      return { ...node, object: transformNode(checker, lookup, node.object) };
    default:
      return node;
  }
}

function transformStatement(
  checker: ts.TypeChecker,
  lookup: ArraySourceLookup,
  stmt: TopLevelStmt,
): TopLevelStmt {
  switch (stmt.kind) {
    case "decl":
      return { ...stmt, initializer: transformNode(checker, lookup, stmt.initializer) };
    case "expr":
      return { ...stmt, ir: transformNode(checker, lookup, stmt.ir) };
    case "if":
      return {
        ...stmt,
        condition: transformNode(checker, lookup, stmt.condition),
        then: stmt.then.map((c) => transformStatement(checker, lookup, c)),
        else: stmt.else?.map((c) => transformStatement(checker, lookup, c)),
      };
    case "for":
      return {
        ...stmt,
        init: stmt.init.map((c) => transformStatement(checker, lookup, c)),
        condition: transformNode(checker, lookup, stmt.condition),
        update: stmt.update ? transformNode(checker, lookup, stmt.update) : null,
        body: stmt.body.map((c) => transformStatement(checker, lookup, c)),
      };
    case "forIn":
      return {
        ...stmt,
        object: transformNode(checker, lookup, stmt.object),
        body: stmt.body.map((c) => transformStatement(checker, lookup, c)),
      };
    case "forOf":
      return {
        ...stmt,
        iterable: transformNode(checker, lookup, stmt.iterable),
        body: stmt.body.map((c) => transformStatement(checker, lookup, c)),
      };
    case "while":
    case "doWhile":
      return {
        ...stmt,
        condition: transformNode(checker, lookup, stmt.condition),
        body: stmt.body.map((c) => transformStatement(checker, lookup, c)),
      };
    case "switch":
      return {
        ...stmt,
        discriminant: transformNode(checker, lookup, stmt.discriminant),
        clauses: stmt.clauses.map((clause) =>
          clause.type === "case"
            ? {
                ...clause,
                value: transformNode(checker, lookup, clause.value),
                body: clause.body.map((c) => transformStatement(checker, lookup, c)),
              }
            : {
                ...clause,
                body: clause.body.map((c) => transformStatement(checker, lookup, c)),
              },
        ),
      };
    case "try":
      return {
        ...stmt,
        tryBody: stmt.tryBody.map((c) => transformStatement(checker, lookup, c)),
        catchClause: stmt.catchClause
          ? {
              ...stmt.catchClause,
              body: stmt.catchClause.body.map((c) => transformStatement(checker, lookup, c)),
            }
          : undefined,
        finallyBlock: stmt.finallyBlock?.map((c) => transformStatement(checker, lookup, c)),
      };
    case "throw":
      return { ...stmt, expression: transformNode(checker, lookup, stmt.expression) };
    case "function":
      return {
        ...stmt,
        body: stmt.body.map((c) => transformStatement(checker, lookup, c)),
      };
    case "return":
      return { ...stmt, value: stmt.value ? transformNode(checker, lookup, stmt.value) : undefined };
    case "break":
    case "continue":
      return stmt;
  }
}

export function resolveNativeArrayPass(params: {
  statements: TopLevelStmt[];
  checker: ts.TypeChecker;
  checkerByFile?: ReadonlyMap<string, ts.TypeChecker>;
  orderedSources: readonly ts.SourceFile[];
}): TopLevelStmt[] {
  const lookup: ArraySourceLookup = {
    checkerByFile: params.checkerByFile,
  };
  return params.statements.map((stmt) => transformStatement(params.checker, lookup, stmt));
}
