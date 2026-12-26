/**
 * Post-lowering pass that rewrites calls on an imported native singleton
 * (`u32` from native:u32, `crypto` from native:crypto, the default export of
 * native:assert) to flat functions.
 *
 * The receiver is compile-time only; each operation evaluates its arguments
 * exactly once. Uses are matched by the import symbol at each location, so
 * aliases resolve and shadowing locals are left alone. A method is named by its
 * path from the singleton (`strictEqual`, `strict.equal`); `values` names the
 * members that are also read as values (`const eq = assert.strictEqual`).
 */
import ts from "typescript";
import { sourceImportsModule } from "./source-imports.ts";
import type { IRMemberAccess, IRNode, TopLevelStmt } from "../ir/nodes.ts";

interface TransformEnv {
  uses: Set<string>;
  methods: Readonly<Record<string, string>>;
  values: Readonly<Record<string, string>>;
}

/** `singleton.a.b` -> "a.b" when the root is a use of the singleton import. */
function singletonPath(node: IRNode, env: TransformEnv): string | null {
  if (node.kind !== "MemberAccess" || typeof node.property !== "string") return null;
  const object = node.object;
  // A captured alias (`const assert = ...` read inside a closure) is a record slot read that stands for the identifier.
  if (object.kind === "Identifier" || (object.kind === "MemberAccess" && object.capturedBinding !== undefined)) {
    if (object.loc?.file === undefined) return null;
    return env.uses.has(locationKey(object.loc.file, object.loc.line, object.loc.column)) ? node.property : null;
  }
  const parent = singletonPath(object, env);
  return parent === null ? null : `${parent}.${node.property}`;
}

function locationKey(file: string, line: number, column: number): string {
  return `${file}:${line}:${column + 1}`;
}

interface SingletonTarget {
  moduleName: string;
  bindingName: string;
  /** First segment of every member the pass rewrites (`ok`, `strict`): what a receiver of the singleton's type exposes. */
  members: readonly string[];
}

/** `(x as T)!` -> `x`. */
function skipWrappers(expression: ts.Expression): ts.Expression {
  let current = expression;
  while (
    ts.isParenthesizedExpression(current) || ts.isAsExpression(current) || ts.isNonNullExpression(current) ||
    ts.isSatisfiesExpression(current) || ts.isTypeAssertionExpression(current)
  ) current = current.expression;
  return current;
}

function isConstDeclaration(declaration: ts.VariableDeclaration): boolean {
  return ts.isVariableDeclarationList(declaration.parent) && (declaration.parent.flags & ts.NodeFlags.Const) !== 0;
}

/** The singleton import itself: a named import of `bindingName`, or the default import for "default". */
function isTargetImport(declaration: ts.Declaration, target: SingletonTarget): boolean {
  const importDeclaration =
    ts.isImportSpecifier(declaration) &&
      (declaration.propertyName?.text ?? declaration.name.text) === target.bindingName
      ? declaration.parent.parent.parent
      : target.bindingName === "default" && ts.isImportClause(declaration) && declaration.name
        ? declaration.parent
        : undefined;
  return importDeclaration !== undefined && ts.isImportDeclaration(importDeclaration) &&
    ts.isStringLiteral(importDeclaration.moduleSpecifier) &&
    importDeclaration.moduleSpecifier.text === target.moduleName;
}

const MAX_ALIAS_CHAIN = 8;

/**
 * Whether `symbol` is the singleton import or an alias of it: `const a = singleton`
 * (any chain, in this file or exported and imported by another). The receiver is
 * compile-time only, so an alias keeps working only if its uses are rewritten too.
 */
function isSingletonSymbol(checker: ts.TypeChecker, symbol: ts.Symbol | undefined, target: SingletonTarget,
  depth = 0): boolean {
  const declaration = symbol?.declarations?.[0];
  if (symbol === undefined || declaration === undefined || depth > MAX_ALIAS_CHAIN) return false;
  if (isTargetImport(declaration, target)) return true;
  if (ts.isVariableDeclaration(declaration)) {
    const initializer = declaration.initializer === undefined ? undefined : skipWrappers(declaration.initializer);
    return isConstDeclaration(declaration) && initializer !== undefined && ts.isIdentifier(initializer) &&
      isSingletonSymbol(checker, checker.getSymbolAtLocation(initializer), target, depth + 1);
  }
  if ((ts.isImportSpecifier(declaration) || ts.isExportSpecifier(declaration)) && (symbol.flags & ts.SymbolFlags.Alias) !== 0) {
    return isSingletonSymbol(checker, checker.getAliasedSymbol(symbol), target, depth + 1);
  }
  return false;
}

/**
 * A use that hands the singleton to code where a receiver is read off it without
 * the pass seeing the source (an argument typed as the module, an object field, a
 * return value, a `let`): `x.ok(...)` there would call a property of a plain
 * function. A callback argument (`list.forEach(assert)`) is a legitimate value.
 */
function escapesWithMembers(checker: ts.TypeChecker, node: ts.Identifier, target: SingletonTarget): boolean {
  const parent = node.parent;
  if (ts.isPropertyAssignment(parent) ? parent.initializer === node
    : ts.isShorthandPropertyAssignment(parent) || ts.isArrayLiteralExpression(parent) ||
      ts.isReturnStatement(parent) || ts.isExportAssignment(parent)) return true;
  if (ts.isVariableDeclaration(parent)) return parent.initializer === node && !isConstDeclaration(parent);
  if (ts.isBinaryExpression(parent)) {
    return parent.operatorToken.kind === ts.SyntaxKind.EqualsToken && parent.right === node;
  }
  if ((ts.isCallExpression(parent) || ts.isNewExpression(parent)) && parent.arguments?.includes(node)) {
    const contextual = checker.getContextualType(node);
    return contextual !== undefined && target.members.some((member) => contextual.getProperty(member) !== undefined);
  }
  return false;
}

/**
 * Match the actual import symbol at each use, including aliases and shadows. An
 * alias exported by one module is used in others that never import the module:
 * those are searched for the alias' names only.
 */
function collectSingletonUses(fallbackChecker: ts.TypeChecker, sources: readonly ts.SourceFile[],
  target: SingletonTarget, checkerByFile?: ReadonlyMap<string, ts.TypeChecker>): Set<string> {
  const uses = new Set<string>();
  const aliasNames = new Set<string>();
  // A runtime module's AST belongs to its own program, so its own checker resolves its symbols.
  const checkerOf = (source: ts.SourceFile): ts.TypeChecker => checkerByFile?.get(source.fileName) ?? fallbackChecker;
  const scan = (source: ts.SourceFile, matches: (node: ts.Identifier) => boolean): void => {
    const checker = checkerOf(source);
    const visit = (node: ts.Node): void => {
      // `{ assert }`: the name's own symbol is the property, the value's is the binding.
      const symbolOf = (identifier: ts.Identifier): ts.Symbol | undefined =>
        ts.isShorthandPropertyAssignment(identifier.parent) && identifier.parent.name === identifier
          ? checker.getShorthandAssignmentValueSymbol(identifier.parent)
          : checker.getSymbolAtLocation(identifier);
      if (ts.isIdentifier(node) && matches(node) && isSingletonSymbol(checker, symbolOf(node), target)) {
        const position = source.getLineAndCharacterOfPosition(node.getStart(source));
        uses.add(locationKey(source.fileName, position.line + 1, position.character));
        const declaration = ts.isVariableDeclaration(node.parent) && node.parent.name === node ? node.parent : undefined;
        if (declaration !== undefined) aliasNames.add(node.text);
        if (escapesWithMembers(checker, node, target)) {
          throw new Error(
            `${source.fileName}:${position.line + 1}: o import ${target.bindingName === "default" ? "default" : `"${target.bindingName}"`} ` +
            `de ${target.moduleName} perde os métodos ao ser passado como valor (${target.members.slice(0, 3).join(", ")}...): ` +
            `um receptor lido de argumento, campo ou retorno não é reescrito. Use o import diretamente ou um alias \`const\`.`);
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(source);
  };
  const importing = sources.filter((source) => !source.isDeclarationFile && sourceImportsModule(source, target.moduleName));
  for (const source of importing) scan(source, () => true);
  if (aliasNames.size === 0) return uses;
  const scanned = new Set(importing);
  for (const source of sources) {
    if (source.isDeclarationFile || scanned.has(source)) continue;
    // `import { assert as check } from "./lib"` renames the alias for this file.
    const names = new Set(aliasNames);
    for (const statement of source.statements) {
      const bindings = ts.isImportDeclaration(statement) ? statement.importClause?.namedBindings : undefined;
      if (bindings === undefined || !ts.isNamedImports(bindings)) continue;
      for (const element of bindings.elements) {
        if (element.propertyName !== undefined && aliasNames.has(element.propertyName.text)) names.add(element.name.text);
      }
    }
    if (![...names].some((name) => source.text.includes(name))) continue;
    scan(source, (node) => names.has(node.text));
  }
  return uses;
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
      const path = singletonPath(node, env);
      const value = path === null ? undefined : env.values[path];
      if (value) return { kind: "Identifier", name: value, loc: node.loc };
      const object = transformNode(node.object, env);
      const property =
        typeof node.property === "string"
          ? node.property
          : transformNode(node.property, env);
      return { ...node, object, property };
    }
    case "Call": {
      const args = node.args.map((arg) => transformNode(arg, env));
      const path = singletonPath(node.callee, env);
      const callee = transformNode(node.callee, env);
      if (path !== null) {
        const intrinsic = env.methods[path];
        if (intrinsic) {
          // Drop the singleton receiver; the intrinsic takes the raw args directly.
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

export function resolveNativeSingletonPass(params: {
  statements: TopLevelStmt[];
  checker: ts.TypeChecker;
  checkerByFile?: ReadonlyMap<string, ts.TypeChecker>;
  orderedSources: readonly ts.SourceFile[];
  moduleName: string;
  bindingName: string;
  methods: Readonly<Record<string, string>>;
  values?: Readonly<Record<string, string>>;
}): TopLevelStmt[] {
  const members = [...new Set([...Object.keys(params.methods), ...Object.keys(params.values ?? {})]
    .map((path) => path.split(".")[0]!))];
  const uses = collectSingletonUses(params.checker, params.orderedSources,
    { moduleName: params.moduleName, bindingName: params.bindingName, members }, params.checkerByFile);
  if (uses.size === 0) return params.statements;
  const env: TransformEnv = { uses, methods: params.methods, values: params.values ?? {} };
  return params.statements.map((stmt) => transformStatement(stmt, env));
}
