/**
 * Rewrites aliased imports from `native:ts` back to canonical intrinsic names.
 */
import ts from "typescript";
import { sourceImportsModule } from "../../optimizer/source-imports.ts";
import type { IRNode, TopLevelStmt } from "../../ir/nodes.ts";
import { sourceExpressionOf } from "../../optimizer/member-source.ts";

/** The name `native:ts` gives an identifier imported from it, whatever the source calls it. */
type IntrinsicNames = (node: Extract<IRNode, { kind: "Identifier" }>) => string | undefined;

function intrinsicNames(checker: ts.TypeChecker, sources: ReadonlySet<ts.SourceFile>): IntrinsicNames {
  return (node) => {
    const source = sourceExpressionOf(node);
    if (source === null || !ts.isIdentifier(source) || source.text !== node.name || !sources.has(source.getSourceFile())) return undefined;
    const declaration = checker.getSymbolAtLocation(source)?.declarations?.[0];
    if (!declaration || !ts.isImportSpecifier(declaration)) return undefined;
    const from = declaration.parent.parent.parent.moduleSpecifier;
    return ts.isStringLiteral(from) && from.text === "native:ts" ? (declaration.propertyName ?? declaration.name).text : undefined;
  };
}

function transformNode(names: IntrinsicNames, node: IRNode): IRNode {
  switch (node.kind) {
    case "Identifier":
      return { ...node, name: names(node) ?? node.name };
    case "Binary":
      return { ...node, left: transformNode(names, node.left), right: transformNode(names, node.right) };
    case "Unary":
      return { ...node, operand: transformNode(names, node.operand) };
    case "Conditional":
      return {
        ...node,
        condition: transformNode(names, node.condition),
        consequent: transformNode(names, node.consequent),
        alternate: transformNode(names, node.alternate),
      };
    case "NullishCoalescing":
      return { ...node, left: transformNode(names, node.left), right: transformNode(names, node.right) };
    case "TemplateLiteral":
      return { ...node, expressions: node.expressions.map((expr) => transformNode(names, expr)) };
    case "TaggedTemplate":
      return {
        ...node,
        tag: transformNode(names, node.tag),
        expressions: node.expressions.map((expr) => transformNode(names, expr)),
      };
    case "ObjectLiteral":
      return {
        ...node,
        properties: node.properties.map((property) => ({
          key: property.key,
          value: transformNode(names, property.value),
        })),
      };
    case "ArrayLiteral":
      return { ...node, elements: node.elements.map((element) => transformNode(names, element)) };
    case "Closure":
      return { ...node, environment: transformNode(names, node.environment) };
    case "AwaitExpression":
      return { ...node, operand: transformNode(names, node.operand) };
    case "MemberAccess":
      return {
        ...node,
        object: transformNode(names, node.object),
        property: typeof node.property === "string" ? node.property : transformNode(names, node.property),
      };
    case "Call":
      return {
        ...node,
        callee: transformNode(names, node.callee),
        args: node.args.map((arg) => transformNode(names, arg)),
        thisArg: node.thisArg ? transformNode(names, node.thisArg) : undefined,
      };
    case "Assignment":
      return {
        ...node,
        target:
          node.target.kind === "Identifier"
            ? transformNode(names, node.target)
            : {
                ...node.target,
                object: transformNode(names, node.target.object),
                property:
                  typeof node.target.property === "string"
                    ? node.target.property
                    : transformNode(names, node.target.property),
              },
        value: transformNode(names, node.value),
      };
    case "PrefixIncDec":
    case "PostfixIncDec":
      return node.target.kind === "Identifier"
        ? { ...node, target: transformNode(names, node.target) }
        : {
            ...node,
            target: {
              ...node.target,
              object: transformNode(names, node.target.object),
              property:
                typeof node.target.property === "string"
                  ? node.target.property
                  : transformNode(names, node.target.property),
            },
          };
    case "LoadField":
      return { ...node, object: transformNode(names, node.object) };
    case "StoreField":
      return {
        ...node,
        object: transformNode(names, node.object),
        value: transformNode(names, node.value),
      };
    case "CheckPresence":
    case "SetPresence":
    case "ClearPresence":
      return { ...node, object: transformNode(names, node.object) };
    default:
      return node;
  }
}

function transformStatement(names: IntrinsicNames, stmt: TopLevelStmt): TopLevelStmt {
  switch (stmt.kind) {
    case "function":
      return {
        ...stmt,
        body: stmt.body.map((child) => transformStatement(names, child)),
      };
    case "decl":
      return { ...stmt, initializer: transformNode(names, stmt.initializer) };
    case "expr":
      return { ...stmt, ir: transformNode(names, stmt.ir) };
    case "return":
      return {
        ...stmt,
        value: stmt.value ? transformNode(names, stmt.value) : stmt.value,
      };
    case "if":
      return {
        ...stmt,
        condition: transformNode(names, stmt.condition),
        then: stmt.then.map((child) => transformStatement(names, child)),
        else: stmt.else?.map((child) => transformStatement(names, child)),
      };
    case "for":
      return {
        ...stmt,
        init: stmt.init.map((child) => transformStatement(names, child)),
        condition: transformNode(names, stmt.condition),
        update: stmt.update ? transformNode(names, stmt.update) : undefined,
        body: stmt.body.map((child) => transformStatement(names, child)),
      };
    case "forIn":
      return {
        ...stmt,
        object: transformNode(names, stmt.object),
        body: stmt.body.map((child) => transformStatement(names, child)),
      };
    case "forOf":
      return {
        ...stmt,
        iterable: transformNode(names, stmt.iterable),
        body: stmt.body.map((child) => transformStatement(names, child)),
      };
    case "while":
    case "doWhile":
      return {
        ...stmt,
        condition: transformNode(names, stmt.condition),
        body: stmt.body.map((child) => transformStatement(names, child)),
      };
    case "switch":
      return {
        ...stmt,
        discriminant: transformNode(names, stmt.discriminant),
        clauses: stmt.clauses.map((clause) =>
          clause.type === "case"
            ? {
                ...clause,
                value: transformNode(names, clause.value),
                body: clause.body.map((child) => transformStatement(names, child)),
              }
            : {
                ...clause,
                body: clause.body.map((child) => transformStatement(names, child)),
              }),
      };
    case "try":
      return {
        ...stmt,
        tryBody: stmt.tryBody.map((child) => transformStatement(names, child)),
        catchClause: stmt.catchClause
          ? {
              ...stmt.catchClause,
              body: stmt.catchClause.body.map((child) => transformStatement(names, child)),
            }
          : undefined,
        finallyBlock: stmt.finallyBlock?.map((child) => transformStatement(names, child)),
      };
    case "throw":
      return { ...stmt, expression: transformNode(names, stmt.expression) };
    case "function":
      return { ...stmt, body: stmt.body.map((child) => transformStatement(names, child)) };
    case "break":
    case "continue":
      return stmt;
  }
}

export function resolveNativeTsPass(params: {
  statements: TopLevelStmt[];
  checker: ts.TypeChecker;
  orderedSources: readonly ts.SourceFile[];
}): TopLevelStmt[] {
  const importing = new Set(params.orderedSources.filter((source) => !source.isDeclarationFile && sourceImportsModule(source, "native:ts")));
  if (importing.size === 0) return params.statements;
  const names = intrinsicNames(params.checker, importing);
  return params.statements.map((stmt) => transformStatement(names, stmt));
}
