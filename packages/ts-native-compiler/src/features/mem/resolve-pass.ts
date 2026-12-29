/**
 * Post-lowering pass that rewrites canonical native:mem usage to flat intrinsics.
 *
 * `mem.readU32(p, off)` (a Call whose callee is a MemberAccess on the imported
 * `mem` singleton) becomes `__ntsc_mem_read_u32_native(p, off)` (a Call on a flat
 * Identifier the emitter lowers inline). Unlike native:map, `mem` is a singleton
 * — there is no constructor and no per-variable tracking — so the receiver is not
 * threaded as an argument.
 * `mem.bytes(view)` is a field of the runtime class of the view (`typedarray/runtime`).
 */
import ts from "typescript";
import type { IRMemberAccess, IRNode, TopLevelStmt } from "../../ir/nodes.ts";
import { NATIVE_TS_MEM_INTRINSICS } from "../ts/catalog.ts";

const MEM_METHOD_TO_INTRINSIC: Record<string, string> = {
  readU8: NATIVE_TS_MEM_INTRINSICS.readU8Native,
  readI8: NATIVE_TS_MEM_INTRINSICS.readI8Native,
  readU16: NATIVE_TS_MEM_INTRINSICS.readU16Native,
  readI16: NATIVE_TS_MEM_INTRINSICS.readI16Native,
  readU32: NATIVE_TS_MEM_INTRINSICS.readU32Native,
  readI32: NATIVE_TS_MEM_INTRINSICS.readI32Native,
  readF32: NATIVE_TS_MEM_INTRINSICS.readF32Native,
  readF64: NATIVE_TS_MEM_INTRINSICS.readF64Native,
  readUsize: NATIVE_TS_MEM_INTRINSICS.readUsizeNative,
  writeU8: NATIVE_TS_MEM_INTRINSICS.writeU8Native,
  writeI8: NATIVE_TS_MEM_INTRINSICS.writeI8Native,
  writeU16: NATIVE_TS_MEM_INTRINSICS.writeU16Native,
  writeI16: NATIVE_TS_MEM_INTRINSICS.writeI16Native,
  writeU32: NATIVE_TS_MEM_INTRINSICS.writeU32Native,
  writeI32: NATIVE_TS_MEM_INTRINSICS.writeI32Native,
  writeF32: NATIVE_TS_MEM_INTRINSICS.writeF32Native,
  writeF64: NATIVE_TS_MEM_INTRINSICS.writeF64Native,
  writeUsize: NATIVE_TS_MEM_INTRINSICS.writeUsizeNative,
  readPtr: NATIVE_TS_MEM_INTRINSICS.readPtrNative,
  writePtr: NATIVE_TS_MEM_INTRINSICS.writePtrNative,
  copy: NATIVE_TS_MEM_INTRINSICS.copyNative,
  fill: NATIVE_TS_MEM_INTRINSICS.fillNative,
  addr: NATIVE_TS_MEM_INTRINSICS.addrNative,
  wordBytes: NATIVE_TS_MEM_INTRINSICS.wordBytesNative,
};

interface TransformEnv {
  memBindingNames: Set<string>;
}

function collectMemBindingNames(sources: readonly ts.SourceFile[]): Set<string> {
  const names = new Set<string>();
  for (const source of sources) {
    if (source.isDeclarationFile) continue;
    ts.forEachChild(source, (node) => {
      if (!ts.isImportDeclaration(node)) return;
      if (!ts.isStringLiteral(node.moduleSpecifier)) return;
      if (node.moduleSpecifier.text !== "native:mem") return;
      const named = node.importClause?.namedBindings;
      if (!named || !ts.isNamedImports(named)) return;
      for (const entry of named.elements) {
        const exported = entry.propertyName?.text ?? entry.name.text;
        if (exported === "mem") names.add(entry.name.text);
      }
    });
  }
  return names;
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
      return { ...node, operand: transformNode(node.operand, env) };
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
      return { ...node, environment: transformNode(node.environment, env) };
    case "AwaitExpression":
      return { ...node, operand: transformNode(node.operand, env) };
    case "MemberAccess": {
      const object = transformNode(node.object, env);
      const property =
        typeof node.property === "string"
          ? node.property
          : transformNode(node.property, env);
      return { ...node, object, property };
    }
    case "Call": {
      const callee = transformNode(node.callee, env);
      const args = node.args.map((arg) => transformNode(arg, env));
      if (
        callee.kind === "MemberAccess" &&
        callee.object.kind === "Identifier" &&
        env.memBindingNames.has(callee.object.name) &&
        typeof callee.property === "string"
      ) {
        const view = args[0];
        if (callee.property === "bytes" && view !== undefined) return { kind: "MemberAccess", object: view, property: "__ntsc_address", loc: node.loc };
        const intrinsic = MEM_METHOD_TO_INTRINSIC[callee.property];
        if (intrinsic) {
          // Drop the `mem` receiver; the intrinsic takes the raw args directly.
          return {
            kind: "Call",
            callee: { kind: "Identifier", name: intrinsic, loc: node.loc },
            args,
            loc: node.loc,
          };
        }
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
    case "decl":
      return { ...stmt, initializer: transformNode(stmt.initializer, env) };
    case "expr":
      return { ...stmt, ir: transformNode(stmt.ir, env) };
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
    case "forOf":
      return {
        ...stmt,
        iterable: transformNode(stmt.iterable, env),
        body: stmt.body.map((child) => transformStatement(child, env)),
      };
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
      const body = stmt.body.map((child) => transformStatement(child, env));
      return { ...stmt, body };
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

export function resolveNativeMemPass(params: {
  statements: TopLevelStmt[];
  checker: ts.TypeChecker;
  orderedSources: readonly ts.SourceFile[];
}): TopLevelStmt[] {
  const memBindingNames = collectMemBindingNames(params.orderedSources);
  if (memBindingNames.size === 0) return params.statements;
  const env: TransformEnv = { memBindingNames };
  return params.statements.map((stmt) => transformStatement(stmt, env));
}
