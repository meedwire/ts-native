/**
 * IR rewrite for `native:ffi` wrapper declarations.
 */
import type ts from "typescript";
import type {
  IRNode,
  IRFunctionDeclaration,
  TopLevelStmt,
} from "../../ir/nodes.ts";
import type { NativeFfiBindings, NativeFfiFunctionBinding } from "./bindings.ts";

function toFfiFunctionStatement(
  _name: string,
  binding: NativeFfiFunctionBinding,
): IRFunctionDeclaration {
  return {
    kind: "function",
    name: binding.emittedName,
    params: binding.params,
    paramTypes: binding.paramHints,
    rawJniParamAbiKinds: binding.ffi.rawJniParamAbiKinds,
    rawJniReturnAbiKind: binding.ffi.rawJniReturnAbiKind,
    body: [],
    ffi: binding.ffi,
    ...(binding.rawLane ? { rawLane: true } : {}),
  };
}

function transformNode(renameByName: ReadonlyMap<string, string>, node: IRNode): IRNode {
  switch (node.kind) {
    case "Identifier":
      return renameByName.has(node.name)
        ? { ...node, name: renameByName.get(node.name)! }
        : node;
    case "Binary":
      return { ...node, left: transformNode(renameByName, node.left), right: transformNode(renameByName, node.right) };
    case "Unary":
      return { ...node, operand: transformNode(renameByName, node.operand) };
    case "Conditional":
      return {
        ...node,
        condition: transformNode(renameByName, node.condition),
        consequent: transformNode(renameByName, node.consequent),
        alternate: transformNode(renameByName, node.alternate),
      };
    case "NullishCoalescing":
      return { ...node, left: transformNode(renameByName, node.left), right: transformNode(renameByName, node.right) };
    case "TemplateLiteral":
      return { ...node, expressions: node.expressions.map((expr) => transformNode(renameByName, expr)) };
    case "TaggedTemplate":
      return {
        ...node,
        tag: transformNode(renameByName, node.tag),
        expressions: node.expressions.map((expr) => transformNode(renameByName, expr)),
      };
    case "ObjectLiteral":
      return {
        ...node,
        properties: node.properties.map((property) => ({
          key: property.key,
          value: transformNode(renameByName, property.value),
        })),
      };
    case "ArrayLiteral":
      return { ...node, elements: node.elements.map((element) => transformNode(renameByName, element)) };
    case "Closure":
      return { ...node, environment: transformNode(renameByName, node.environment) };
    case "AwaitExpression":
      return { ...node, operand: transformNode(renameByName, node.operand) };
    case "MemberAccess":
      return {
        ...node,
        object: transformNode(renameByName, node.object),
        property: typeof node.property === "string" ? node.property : transformNode(renameByName, node.property),
      };
    case "Call":
      return {
        ...node,
        callee: transformNode(renameByName, node.callee),
        args: node.args.map((arg) => transformNode(renameByName, arg)),
        thisArg: node.thisArg ? transformNode(renameByName, node.thisArg) : undefined,
      };
    case "Assignment":
      return {
        ...node,
        target:
          node.target.kind === "Identifier"
            ? transformNode(renameByName, node.target)
            : {
                ...node.target,
                object: transformNode(renameByName, node.target.object),
                property:
                  typeof node.target.property === "string"
                    ? node.target.property
                    : transformNode(renameByName, node.target.property),
              },
        value: transformNode(renameByName, node.value),
      };
    case "PrefixIncDec":
    case "PostfixIncDec":
      return node.target.kind === "Identifier"
        ? { ...node, target: transformNode(renameByName, node.target) }
        : {
            ...node,
            target: {
              ...node.target,
              object: transformNode(renameByName, node.target.object),
              property:
                typeof node.target.property === "string"
                  ? node.target.property
                  : transformNode(renameByName, node.target.property),
            },
          };
    case "LoadField":
      return { ...node, object: transformNode(renameByName, node.object) };
    case "StoreField":
      return {
        ...node,
        object: transformNode(renameByName, node.object),
        value: transformNode(renameByName, node.value),
      };
    case "CheckPresence":
    case "SetPresence":
    case "ClearPresence":
      return { ...node, object: transformNode(renameByName, node.object) };
    default:
      return node;
  }
}

function declaredNames(statements: readonly TopLevelStmt[]): string[] {
  return statements.flatMap((stmt) => (stmt.kind === "decl" || stmt.kind === "function" ? [stmt.name] : []));
}

/** What is left to rename where these names mean something else. */
function withoutNames(renameByName: ReadonlyMap<string, string>, names: readonly string[]): ReadonlyMap<string, string> {
  if (!names.some((name) => renameByName.has(name))) return renameByName;
  return new Map([...renameByName].filter(([name]) => !names.includes(name)));
}

/**
 * The statements of a block. A name that the block declares is its own, in all of it: the locals of the code that the compiler writes
 * (the typed JSON reader has one called `end`) never went through the rename of the program.
 */
function transformBlock(renameByName: ReadonlyMap<string, string>, statements: TopLevelStmt[], more: readonly string[] = []): TopLevelStmt[] {
  const inside = withoutNames(renameByName, [...declaredNames(statements), ...more]);
  return statements.map((child) => transformStatement(inside, child));
}

function transformStatement(
  renameByName: ReadonlyMap<string, string>,
  stmt: TopLevelStmt,
): TopLevelStmt {
  switch (stmt.kind) {
    case "function":
      return {
        ...stmt,
        body: transformBlock(renameByName, stmt.body, stmt.params),
      };
    case "decl":
      return { ...stmt, initializer: transformNode(renameByName, stmt.initializer) };
    case "expr":
      return { ...stmt, ir: transformNode(renameByName, stmt.ir) };
    case "return":
      return {
        ...stmt,
        value: stmt.value ? transformNode(renameByName, stmt.value) : stmt.value,
      };
    case "throw":
      return {
        ...stmt,
        expression: transformNode(renameByName, stmt.expression),
      };
    case "if":
      return {
        ...stmt,
        condition: transformNode(renameByName, stmt.condition),
        then: transformBlock(renameByName, stmt.then),
        else: stmt.else && transformBlock(renameByName, stmt.else),
      };
    case "for": {
      const inside = withoutNames(renameByName, declaredNames(stmt.init));
      return {
        ...stmt,
        init: transformBlock(inside, stmt.init),
        condition: transformNode(inside, stmt.condition),
        update: stmt.update ? transformNode(inside, stmt.update) : undefined,
        body: transformBlock(inside, stmt.body),
      };
    }
    case "forIn":
      return {
        ...stmt,
        object: transformNode(renameByName, stmt.object),
        body: transformBlock(renameByName, stmt.body, [stmt.variable]),
      };
    case "forOf":
      return {
        ...stmt,
        iterable: transformNode(renameByName, stmt.iterable),
        body: transformBlock(renameByName, stmt.body, [stmt.variable]),
      };
    case "while":
    case "doWhile":
      return {
        ...stmt,
        condition: transformNode(renameByName, stmt.condition),
        body: transformBlock(renameByName, stmt.body),
      };
    case "switch": {
      const inside = withoutNames(renameByName, stmt.clauses.flatMap((clause) => declaredNames(clause.body)));
      return {
        ...stmt,
        discriminant: transformNode(renameByName, stmt.discriminant),
        clauses: stmt.clauses.map((clause) =>
          clause.type === "case"
            ? {
                ...clause,
                value: transformNode(inside, clause.value),
                body: transformBlock(inside, clause.body),
              }
            : {
                ...clause,
                body: transformBlock(inside, clause.body),
              }),
      };
    }
    case "try":
      return {
        ...stmt,
        tryBody: transformBlock(renameByName, stmt.tryBody),
        catchClause: stmt.catchClause
          ? {
              ...stmt.catchClause,
              body: transformBlock(renameByName, stmt.catchClause.body, stmt.catchClause.variable === undefined ? [] : [stmt.catchClause.variable]),
            }
          : undefined,
        finallyBlock: stmt.finallyBlock && transformBlock(renameByName, stmt.finallyBlock),
      };
    case "break":
    case "continue":
      return stmt;
  }
}

/**
 * Os bindings sao coletados do AST, com o nome que o fonte declara. A IR ja sai
 * do lowering com o rename por colisao aplicado (`X` -> `X__<modulo>`), entao
 * casar pelo nome do fonte deixaria a declaracao renomeada na IR: um handle
 * `foreign.lib("c")` sobreviveria ate o emissor, que morre com
 * `Unresolved identifier: foreign`. Aqui cada binding passa a responder pelo
 * nome que o lowering deu a SUA declaracao. Sem plano de rename, os mapas
 * originais seguem intactos.
 */
function bindingsUnderRenames(
  bindings: NativeFfiBindings,
  renames: ReadonlyMap<string, string> | undefined,
): { functionBindings: ReadonlyMap<string, NativeFfiFunctionBinding>; removedDeclNames: ReadonlySet<string> } {
  if (!renames || renames.size === 0) {
    return { functionBindings: bindings.functionBindings, removedDeclNames: bindings.removedDeclNames };
  }
  const functionBindings = new Map<string, NativeFfiFunctionBinding>();
  for (const binding of bindings.functionBindings.values()) {
    if (binding.declKey === undefined) functionBindings.set(binding.localName, binding);
  }
  for (const [declKey, binding] of bindings.functionBindingsByDeclKey) {
    const name = renames.get(declKey) ?? binding.localName;
    functionBindings.set(
      name,
      name === binding.localName
        ? binding
        : {
            ...binding,
            localName: name,
            emittedName: `__ntsc_ffi_${name}`,
            ffi: binding.ffi.kind === "indirect" ? { ...binding.ffi, symbol: name } : binding.ffi,
          },
    );
  }
  const removedDeclNames = new Set<string>();
  for (const [declKey, localName] of bindings.removedDeclKeys) {
    removedDeclNames.add(renames.get(declKey) ?? localName);
  }
  for (const name of bindings.removedDeclNames) {
    if (![...bindings.removedDeclKeys.values()].includes(name)) removedDeclNames.add(name);
  }
  return { functionBindings, removedDeclNames };
}

/**
 * The bindings of the sources that are compiled. A file that the program names only for its types gives none: no rename tells its names from the
 * ones of the other files, and a `drop` of the FFI there would take the place of a function `drop` here.
 */
function bindingsOfSources(bindings: NativeFfiBindings, sources: readonly ts.SourceFile[]): NativeFfiBindings {
  const compiled = new Set(sources.map((source) => source.fileName));
  const isCompiled = (declKey: string): boolean => compiled.has(declKey.slice(0, declKey.lastIndexOf(":")));
  const functionBindingsByDeclKey = new Map([...bindings.functionBindingsByDeclKey].filter(([key]) => isCompiled(key)));
  const removedDeclKeys = new Map([...bindings.removedDeclKeys].filter(([key]) => isCompiled(key)));
  if (functionBindingsByDeclKey.size === bindings.functionBindingsByDeclKey.size && removedDeclKeys.size === bindings.removedDeclKeys.size) return bindings;
  return {
    ...bindings,
    functionBindings: new Map([...functionBindingsByDeclKey.values()].map((binding) => [binding.localName, binding])),
    functionBindingsByDeclKey,
    removedDeclKeys,
    removedDeclNames: new Set(removedDeclKeys.values()),
  };
}

/** The declarations of the module that this pass takes out or turns into a function: they must be at its top. */
export function compiledFfiNames(bindings: NativeFfiBindings, renames: ReadonlyMap<string, string>): ReadonlySet<string> {
  const { functionBindings, removedDeclNames } = bindingsUnderRenames(bindings, renames);
  return new Set([...functionBindings.keys(), ...removedDeclNames]);
}

export function resolveNativeFfiPass(params: {
  statements: TopLevelStmt[];
  bindings: NativeFfiBindings;
  /** The sources that are compiled, when the bindings are of the whole program. */
  orderedSources?: readonly ts.SourceFile[];
  topLevelRenames?: ReadonlyMap<string, string>;
}): TopLevelStmt[] {
  if (!params.bindings.hasNativeFfi) return params.statements;
  const bindings = params.orderedSources === undefined ? params.bindings : bindingsOfSources(params.bindings, params.orderedSources);
  const effective = bindingsUnderRenames(bindings, params.topLevelRenames);
  const renameByName = new Map(
    [...effective.functionBindings.values()].map((binding) => [
      binding.localName,
      binding.emittedName,
    ]),
  );

  const transformed: TopLevelStmt[] = [];
  for (const originalStmt of params.statements) {
    const stmt = transformStatement(renameByName, originalStmt);
    if (stmt.kind !== "decl") {
      transformed.push(stmt);
      continue;
    }
    const ffiFn = effective.functionBindings.get(stmt.name);
    if (ffiFn) {
      transformed.push(toFfiFunctionStatement(stmt.name, ffiFn));
      continue;
    }
    if (effective.removedDeclNames.has(stmt.name)) {
      continue;
    }
    transformed.push(stmt);
  }
  return transformed;
}
