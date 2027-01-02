/**
 * Post-lowering pass that rewrites canonical native:string usage to intrinsics.
 */
import ts from "typescript";
import { memberSourceOf, type AstMember } from "../../optimizer/member-source.ts";
import type { IRNode, TopLevelStmt } from "../../ir/nodes.ts";
import { typeIsString } from "../../parser/string-iterable.ts";
import type { StringUnicodeRuntime } from "../../runtime/capability-types.ts";
import { NATIVE_TS_STRING_INTRINSICS } from "../ts/catalog.ts";
import { CASE_METHODS, unicodeStringCall } from "./unicode.ts";

export const STRING_METHOD_TO_INTRINSIC: Record<string, string> = {
  charCodeAt: NATIVE_TS_STRING_INTRINSICS.charCodeAtApi,
  codePointAt: NATIVE_TS_STRING_INTRINSICS.codePointAtApi,
  isWellFormed: NATIVE_TS_STRING_INTRINSICS.isWellFormedApi,
  byteAt: NATIVE_TS_STRING_INTRINSICS.byteAtApi,
  byteSlice: NATIVE_TS_STRING_INTRINSICS.byteSliceApi,
  byteIndexOf: NATIVE_TS_STRING_INTRINSICS.byteIndexOfApi,
  byteLastIndexOf: NATIVE_TS_STRING_INTRINSICS.byteLastIndexOfApi,
  charAt: NATIVE_TS_STRING_INTRINSICS.charAtApi,
  slice: NATIVE_TS_STRING_INTRINSICS.sliceApi,
  substring: NATIVE_TS_STRING_INTRINSICS.substringApi,
  indexOf: NATIVE_TS_STRING_INTRINSICS.indexOfApi,
  lastIndexOf: NATIVE_TS_STRING_INTRINSICS.lastIndexOfApi,
  startsWith: NATIVE_TS_STRING_INTRINSICS.startsWithApi,
  endsWith: NATIVE_TS_STRING_INTRINSICS.endsWithApi,
  includes: NATIVE_TS_STRING_INTRINSICS.includesApi,
  toLowerCase: NATIVE_TS_STRING_INTRINSICS.toLowerCaseApi,
  toUpperCase: NATIVE_TS_STRING_INTRINSICS.toUpperCaseApi,
  trim: NATIVE_TS_STRING_INTRINSICS.trimApi,
  trimStart: NATIVE_TS_STRING_INTRINSICS.trimStartApi,
  trimEnd: NATIVE_TS_STRING_INTRINSICS.trimEndApi,
  split: NATIVE_TS_STRING_INTRINSICS.splitApi,
  repeat: NATIVE_TS_STRING_INTRINSICS.repeatApi,
  padStart: NATIVE_TS_STRING_INTRINSICS.padStartApi,
  padEnd: NATIVE_TS_STRING_INTRINSICS.padEndApi,
  replace: NATIVE_TS_STRING_INTRINSICS.replaceApi,
  replaceAll: NATIVE_TS_STRING_INTRINSICS.replaceAllApi,
  at: NATIVE_TS_STRING_INTRINSICS.atApi,
};

/** What `text.method(args)` is, or nothing for a name that is not in the table. */
export function stringMethodCall(method: string, text: IRNode, args: IRNode[], loc: IRNode["loc"]): IRNode | null {
  const intrinsic = Object.hasOwn(STRING_METHOD_TO_INTRINSIC, method) ? STRING_METHOD_TO_INTRINSIC[method] : undefined;
  return intrinsic === undefined ? null : { kind: "Call", callee: { kind: "Identifier", name: intrinsic, loc }, args: [text, ...args], loc };
}

interface StringSourceLookup {
  checkerByFile?: ReadonlyMap<string, ts.TypeChecker>;
  /** native:string's runtime is woven: `any`/`unknown` receivers dispatch at run time. */
  dynamicDispatch: boolean;
}

function getStringPropertyName(astNode: AstMember): string | null {
  if (ts.isPropertyAccessExpression(astNode)) return astNode.name.text;
  const arg = astNode.argumentExpression;
  if (!arg || !ts.isStringLiteralLike(arg)) return null;
  return arg.text;
}

interface StringMemberSources {
  orderedSources: readonly ts.SourceFile[];
  checkerByFile?: ReadonlyMap<string, ts.TypeChecker>;
}

/** Same primitive proof used by rewriting, during runtime dependency discovery. */
export function usesNativeStringMembers(params: StringMemberSources): boolean {
  return usesStringMember(params, (property) => property === "length" || property === "byteLength" || Object.prototype.hasOwnProperty.call(STRING_METHOD_TO_INTRINSIC, property));
}

/** The members of a string that bring a file of `runtime/`. A receiver without a type brings them with `runtime/dynamic.ts`. */
const MEMBER_RUNTIMES: readonly { runtime: StringUnicodeRuntime; word: RegExp; members: ReadonlySet<string> }[] = [
  { runtime: "case", word: /\bto(?:Locale)?(?:Lower|Upper)Case\b/, members: CASE_METHODS },
  { runtime: "code-points", word: /\b(?:codePointAt|isWellFormed)\b/, members: new Set(["codePointAt", "isWellFormed"]) },
];

export function stringMemberRuntimes(params: StringMemberSources): StringUnicodeRuntime[] {
  return MEMBER_RUNTIMES.filter(({ word, members }) => {
    const orderedSources = params.orderedSources.filter((source) => word.test(source.text));
    return usesStringMember({ ...params, orderedSources }, (property) => members.has(property));
  }).map(({ runtime }) => runtime);
}

function usesStringMember(params: StringMemberSources, isOne: (property: string) => boolean): boolean {
  for (const source of params.orderedSources) {
    if (source.isDeclarationFile) continue;
    const checker = params.checkerByFile?.get(source.fileName);
    if (!checker) continue;
    let used = false;
    const visit = (node: ts.Node): void => {
      if (used) return;
      if (ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node)) {
        const property = getStringPropertyName(node);
        if (property && isOne(property)
            && typeIsString(checker.getNonNullableType(checker.getTypeAtLocation(node.expression)))) {
          used = true;
          return;
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(source);
    if (used) return true;
  }
  return false;
}

function resolveStringMember(
  checker: ts.TypeChecker,
  lookup: StringSourceLookup,
  node: Extract<IRNode, { kind: "MemberAccess" }>,
): { object: ts.Expression; property: string; call: ts.CallExpression | null } | null {
  const astNode = memberSourceOf(node);
  if (!astNode) return null;
  const property = getStringPropertyName(astNode);
  if (!property) return null;
  const object = astNode.expression;
  const owner = lookup.checkerByFile?.get(astNode.getSourceFile().fileName) ?? checker;
  if (!typeIsString(owner.getNonNullableType(owner.getTypeAtLocation(object)))) return null;
  return { object, property, call: ts.isCallExpression(astNode.parent) && astNode.parent.expression === astNode ? astNode.parent : null };
}

/**
 * A string method name called on a receiver typed `any` or `unknown`: dispatched
 * at run time by __ntsc_string_method_dynamic (KNOWN_ISSUES §225).
 */
function resolveDynamicStringMethod(
  checker: ts.TypeChecker,
  lookup: StringSourceLookup,
  node: Extract<IRNode, { kind: "MemberAccess" }>,
): string | null {
  if (!lookup.dynamicDispatch) return null;
  const astNode = memberSourceOf(node);
  if (!astNode || !ts.isPropertyAccessExpression(astNode)) return null;
  const property = astNode.name.text;
  if (!Object.prototype.hasOwnProperty.call(STRING_METHOD_TO_INTRINSIC, property)) return null;
  const owner = lookup.checkerByFile?.get(astNode.getSourceFile().fileName) ?? checker;
  const flags = owner.getTypeAtLocation(astNode.expression).flags;
  return (flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown)) !== 0 ? property : null;
}

function transformNode(
  checker: ts.TypeChecker,
  lookup: StringSourceLookup,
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
        expressions: node.expressions.map((expr) => transformNode(checker, lookup, expr)),
      };
    case "TaggedTemplate":
      return {
        ...node,
        tag: transformNode(checker, lookup, node.tag),
        expressions: node.expressions.map((expr) => transformNode(checker, lookup, expr)),
      };
    case "ObjectLiteral":
      return {
        ...node,
        properties: node.properties.map((property) => ({
          key: property.key,
          value: transformNode(checker, lookup, property.value),
        })),
      };
    case "ArrayLiteral":
      return { ...node, elements: node.elements.map((element) => transformNode(checker, lookup, element)) };
    case "Closure":
      return { ...node, environment: transformNode(checker, lookup, node.environment) };
    case "AwaitExpression":
      return { ...node, operand: transformNode(checker, lookup, node.operand) };
    case "MemberAccess": {
      const object = transformNode(checker, lookup, node.object);
      const property =
        typeof node.property === "string"
          ? node.property
          : transformNode(checker, lookup, node.property);
      const resolved = resolveStringMember(
        checker,
        lookup,
        node,
      );
      if (resolved?.property === "length") {
        return {
          kind: "Call",
          callee: { kind: "Identifier", name: NATIVE_TS_STRING_INTRINSICS.lengthApi, loc: node.loc },
          args: [object],
          loc: node.loc,
        };
      }
      if (resolved?.property === "byteLength") {
        return {
          kind: "Call",
          callee: { kind: "Identifier", name: NATIVE_TS_STRING_INTRINSICS.byteLengthApi, loc: node.loc },
          args: [object],
          loc: node.loc,
        };
      }
      return { ...node, object, property };
    }
    case "Call": {
      const callee = transformNode(checker, lookup, node.callee);
      const args = node.args.map((arg) => transformNode(checker, lookup, arg));
      if (callee.kind === "MemberAccess") {
        const resolved = resolveStringMember(
          checker,
          lookup,
          node.callee.kind === "MemberAccess" ? node.callee : callee,
        );
        if (resolved) {
          const call = stringMethodCall(resolved.property, callee.object, args, node.loc);
          if (call !== null) return call;
          const unicode = resolved.call === null ? null : unicodeStringCall(resolved.call);
          if (unicode !== null) {
            const taken = [callee.object, ...args.slice(0, unicode.takes)];
            if (unicode.mode !== undefined) taken.push({ kind: "Literal", value: unicode.mode, loc: node.loc });
            return { kind: "Call", callee: { kind: "Identifier", name: unicode.callee, loc: node.loc }, args: taken, loc: node.loc };
          }
        }
        const dynamicMethod = !resolved && !node.spreadArgs
          ? resolveDynamicStringMethod(checker, lookup, node.callee.kind === "MemberAccess" ? node.callee : callee)
          : null;
        if (dynamicMethod !== null) {
          return {
            kind: "Call",
            callee: { kind: "Identifier", name: "__ntsc_string_method_dynamic", loc: node.loc },
            args: [
              callee.object,
              { kind: "StringLiteral", value: dynamicMethod, loc: node.loc },
              { kind: "ArrayLiteral", elements: args, loc: node.loc },
            ],
            loc: node.loc,
          };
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
        target:
          node.target.kind === "Identifier"
            ? node.target
            : {
                ...node.target,
                object: transformNode(checker, lookup, node.target.object),
                property:
                  typeof node.target.property === "string"
                    ? node.target.property
                    : transformNode(checker, lookup, node.target.property),
              },
        value: transformNode(checker, lookup, node.value),
      };
    case "PrefixIncDec":
    case "PostfixIncDec":
      if (node.target.kind !== "MemberAccess") return node;
      return {
        ...node,
        target: {
          ...node.target,
          object: transformNode(checker, lookup, node.target.object),
          property:
            typeof node.target.property === "string"
              ? node.target.property
              : transformNode(checker, lookup, node.target.property),
        },
      };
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
  lookup: StringSourceLookup,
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
        then: stmt.then.map((child) => transformStatement(checker, lookup, child)),
        else: stmt.else?.map((child) => transformStatement(checker, lookup, child)),
      };
    case "for":
      return {
        ...stmt,
        init: stmt.init.map((child) => transformStatement(checker, lookup, child)),
        condition: transformNode(checker, lookup, stmt.condition),
        update: stmt.update ? transformNode(checker, lookup, stmt.update) : null,
        body: stmt.body.map((child) => transformStatement(checker, lookup, child)),
      };
    case "forIn":
      return {
        ...stmt,
        object: transformNode(checker, lookup, stmt.object),
        body: stmt.body.map((child) => transformStatement(checker, lookup, child)),
      };
    case "forOf":
      return {
        ...stmt,
        iterable: transformNode(checker, lookup, stmt.iterable),
        body: stmt.body.map((child) => transformStatement(checker, lookup, child)),
      };
    case "while":
    case "doWhile":
      return {
        ...stmt,
        condition: transformNode(checker, lookup, stmt.condition),
        body: stmt.body.map((child) => transformStatement(checker, lookup, child)),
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
                body: clause.body.map((child) => transformStatement(checker, lookup, child)),
              }
            : {
                ...clause,
                body: clause.body.map((child) => transformStatement(checker, lookup, child)),
              }
        ),
      };
    case "try":
      return {
        ...stmt,
        tryBody: stmt.tryBody.map((child) => transformStatement(checker, lookup, child)),
        catchClause: stmt.catchClause
          ? {
              ...stmt.catchClause,
              body: stmt.catchClause.body.map((child) => transformStatement(checker, lookup, child)),
            }
          : undefined,
        finallyBlock: stmt.finallyBlock?.map((child) => transformStatement(checker, lookup, child)),
      };
    case "throw":
      return { ...stmt, expression: transformNode(checker, lookup, stmt.expression) };
    case "function":
      return {
        ...stmt,
        body: stmt.body.map((child) => transformStatement(checker, lookup, child)),
      };
    case "return":
      return { ...stmt, value: stmt.value ? transformNode(checker, lookup, stmt.value) : undefined };
    case "break":
    case "continue":
      return stmt;
  }
}

/** A program source calls a string method on a receiver typed any/unknown (the pass dispatches it at run time). */
export function usesDynamicStringMethods(program: ts.Program): boolean {
  const checker = program.getTypeChecker();
  return usesDynamicStringMethodsIn(program.getSourceFiles(), () => checker);
}

/**
 * Runtime sources (woven features) calling a string method on an `any` receiver, e.g. the
 * return of a `native:*` helper, which the checker types `any`: without the dispatcher the
 * call stays a property read on a string and throws "is not a function" (KNOWN_ISSUES §255).
 */
export function usesDynamicStringMethodsInRuntime(params: {
  orderedSources: readonly ts.SourceFile[];
  checkerByFile?: ReadonlyMap<string, ts.TypeChecker>;
}): boolean {
  return usesDynamicStringMethodsIn(params.orderedSources, (source) => params.checkerByFile?.get(source.fileName));
}

function usesDynamicStringMethodsIn(
  sources: readonly ts.SourceFile[],
  checkerOf: (source: ts.SourceFile) => ts.TypeChecker | undefined,
): boolean {
  for (const source of sources) {
    const checker = checkerOf(source);
    if (source.isDeclarationFile || !checker) continue;
    let used = false;
    const visit = (node: ts.Node): void => {
      if (used) return;
      if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) &&
        Object.prototype.hasOwnProperty.call(STRING_METHOD_TO_INTRINSIC, node.expression.name.text) &&
        (checker.getTypeAtLocation(node.expression.expression).flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown)) !== 0) {
        used = true;
        return;
      }
      ts.forEachChild(node, visit);
    };
    visit(source);
    if (used) return true;
  }
  return false;
}

export function resolveNativeStringPass(params: {
  statements: TopLevelStmt[];
  checker: ts.TypeChecker;
  checkerByFile?: ReadonlyMap<string, ts.TypeChecker>;
  orderedSources: readonly ts.SourceFile[];
  /** runtime/dynamic.ts is woven: rewrite any/unknown receivers to its dispatcher. */
  dynamicDispatch?: boolean;
}): TopLevelStmt[] {
  const lookup: StringSourceLookup = {
    checkerByFile: params.checkerByFile,
    // The dispatcher (runtime/dynamic.ts) is woven when a source has such a call.
    dynamicDispatch: params.dynamicDispatch === true,
  };
  return params.statements.map((stmt) => transformStatement(params.checker, lookup, stmt));
}
