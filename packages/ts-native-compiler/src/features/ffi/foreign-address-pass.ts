/**
 * Post-lowering pass that rewrites foreign.addressOf(fn) / foreign.symbolAddress(name)
 * to flat intrinsics BEFORE resolveNativeFfiPass consumes the `foreign` chains.
 *
 * foreign.addressOf(worker)            -> __ntsc_foreign_address_of_native("worker")
 * foreign.symbolAddress("ntsc_x")      -> __ntsc_foreign_symbol_address_native("ntsc_x")
 *
 * The emitter loads the symbol's address (loadGlobalAddress) and boxes it as a
 * foreign handle. addressOf's argument must be a direct reference to a top-level
 * function (a bare Identifier at the reference site) so its name is exactly the
 * exported symbol.
 */
import ts from "typescript";
import type { IRMemberAccess, IRNode, TopLevelStmt } from "../../ir/nodes.ts";
import { NATIVE_TS_FOREIGN_INTRINSICS } from "../ts/catalog.ts";

interface TransformEnv {
  foreignNames: Set<string>;
}

function collectForeignBindingNames(sources: readonly ts.SourceFile[]): Set<string> {
  const names = new Set<string>();
  for (const source of sources) {
    if (source.isDeclarationFile) continue;
    ts.forEachChild(source, (node) => {
      if (!ts.isImportDeclaration(node)) return;
      if (!ts.isStringLiteral(node.moduleSpecifier)) return;
      if (node.moduleSpecifier.text !== "native:ffi") return;
      const named = node.importClause?.namedBindings;
      if (!named || !ts.isNamedImports(named)) return;
      for (const entry of named.elements) {
        const exported = entry.propertyName?.text ?? entry.name.text;
        if (exported === "foreign") names.add(entry.name.text);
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
        env.foreignNames.has(callee.object.name) &&
        typeof callee.property === "string"
      ) {
        if (callee.property === "addressOf") {
          const target = node.args[0];
          if (!target || target.kind !== "Identifier") {
            throw new Error(
              "foreign.addressOf(fn) exige referência direta a uma função top-level",
            );
          }
          return {
            kind: "Call",
            callee: {
              kind: "Identifier",
              name: NATIVE_TS_FOREIGN_INTRINSICS.addressOfNative,
              loc: node.loc,
            },
            args: [{ kind: "StringLiteral", value: target.name, loc: node.loc }],
            loc: node.loc,
          };
        }
        if (callee.property === "symbolAddress") {
          const lit = node.args[0];
          if (!lit || lit.kind !== "StringLiteral") {
            throw new Error(
              "foreign.symbolAddress(name) exige um literal de string",
            );
          }
          return {
            kind: "Call",
            callee: {
              kind: "Identifier",
              name: NATIVE_TS_FOREIGN_INTRINSICS.symbolAddressNative,
              loc: node.loc,
            },
            args: [lit],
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
    case "function":
      return { ...stmt, body: stmt.body.map((child) => transformStatement(child, env)) };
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

export function resolveForeignAddressPass(params: {
  statements: TopLevelStmt[];
  orderedSources: readonly ts.SourceFile[];
}): TopLevelStmt[] {
  const foreignNames = collectForeignBindingNames(params.orderedSources);
  if (foreignNames.size === 0) return params.statements;
  const env: TransformEnv = { foreignNames };
  return params.statements.map((stmt) => transformStatement(stmt, env));
}
