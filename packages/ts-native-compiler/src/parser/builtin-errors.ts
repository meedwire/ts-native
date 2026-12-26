/**
 * Classes that extend a built-in error constructor (`class HttpError extends
 * Error`, `class ArgError extends TypeError`) derive from base classes written
 * in TypeScript and woven into the program only when some class needs them:
 * the constructor sets `message` and `name`, like the built-in. Their instances
 * are class instances; `instanceof Error`/`TypeError` follows the class chain
 * to these bases (native errors from `new TypeError(m)` are recognized by their
 * built-in index instead).
 */
import ts from "typescript";
import { builtinErrorBaseClass, builtinErrorIndex, NATIVE_BUILTIN_ERRORS } from "../features/ts/catalog.ts";
import { makesSuppressedError, SUPPRESSED } from "./using.ts";

function extendsBuiltinError(node: ts.ClassLikeDeclaration, checker: ts.TypeChecker): string | null {
  const heritage = node.heritageClauses?.find((clause) => clause.token === ts.SyntaxKind.ExtendsKeyword);
  const expression = heritage?.types[0]?.expression;
  if (!expression || !ts.isIdentifier(expression) || builtinErrorIndex(expression.text) < 0) return null;
  const declaration = checker.getSymbolAtLocation(expression)?.declarations?.[0];
  if (declaration !== undefined && !declaration.getSourceFile().hasNoDefaultLib) return null;
  return expression.text;
}

/** Sources and the checker that owns them (the program, or a feature runtime's program). */
export interface BuiltinErrorSourceGroup {
  sources: readonly ts.SourceFile[];
  checker: ts.TypeChecker;
}

/**
 * The TypeScript source of the base classes the classes of the program and of
 * the woven feature runtimes extend (empty when none). It is lowered before the
 * runtimes, so every class's base exists when the class is created.
 */
/**
 * `TypeError` read as a value (an argument, an array element, `x === Error`),
 * not called, constructed, tested with instanceof, extended or used as a type:
 * it lowers to the prelude's base class.
 */
function builtinErrorValueReference(node: ts.Identifier, checker: ts.TypeChecker): string | null {
  if (builtinErrorIndex(node.text) < 0) return null;
  const parent = node.parent;
  if ((ts.isNewExpression(parent) || ts.isCallExpression(parent)) && parent.expression === node) return null;
  if (ts.isBinaryExpression(parent) && parent.operatorToken.kind === ts.SyntaxKind.InstanceOfKeyword && parent.right === node) return null;
  if (ts.isExpressionWithTypeArguments(parent) || ts.isTypeReferenceNode(parent) || ts.isTypeQueryNode(parent) || ts.isQualifiedName(parent)) return null;
  if (ts.isPropertyAccessExpression(parent) && parent.name === node) return null;
  if (ts.isPropertyAssignment(parent) && parent.name === node) return null;
  if (ts.isImportSpecifier(parent) || ts.isExportSpecifier(parent) || ts.isImportClause(parent)) return null;
  if (!ts.isExpression(node)) return null;
  const declaration = checker.getSymbolAtLocation(node)?.declarations?.[0];
  if (declaration === undefined || !declaration.getSourceFile().hasNoDefaultLib) return null;
  return node.text;
}

/** Name of the prelude function behind `x.constructor` (KNOWN_ISSUES §119). */
/** The file name the prelude is parsed under (its classes answer `name` without the `__ntsc_` prefix). */
export const BUILTIN_ERRORS_PRELUDE_FILE = "__ntsc_builtin_errors.ts";

export const CONSTRUCTOR_OF_FUNCTION = "__ntsc_constructor_of";

/**
 * `x.constructor` read as the language's `Object.prototype.constructor` (the
 * lib's member), not a property the program's types declare.
 */
export function readsLibConstructor(node: ts.PropertyAccessExpression, checker: ts.TypeChecker | undefined): boolean {
  if (node.name.text !== "constructor" || node.questionDotToken !== undefined || checker === undefined) return false;
  const declaration = checker.getSymbolAtLocation(node.name)?.declarations?.[0];
  return declaration !== undefined && declaration.getSourceFile().hasNoDefaultLib;
}

export function builtinErrorPrelude(groups: readonly BuiltinErrorSourceGroup[]): string {
  const needed = new Set<string>();
  let constructorOf = false;
  for (const { sources, checker } of groups) {
    for (const source of sources) {
      if (source.isDeclarationFile) continue;
      const visit = (node: ts.Node): void => {
        if (ts.isClassDeclaration(node) || ts.isClassExpression(node)) {
          const base = extendsBuiltinError(node, checker);
          if (base !== null) {
            needed.add("Error");
            needed.add(base);
          }
        }
        if (ts.isIdentifier(node)) {
          const value = builtinErrorValueReference(node, checker);
          if (value !== null) {
            needed.add("Error");
            needed.add(value);
          }
        }
        // `x.constructor` can be any built-in error's class; a `SuppressedError` has its own.
        if (ts.isPropertyAccessExpression(node) && readsLibConstructor(node, checker)) {
          constructorOf = true;
          for (const name of NATIVE_BUILTIN_ERRORS) if (name !== SUPPRESSED) needed.add(name);
        }
        if (makesSuppressedError(node)) {
          needed.add("Error");
          needed.add(SUPPRESSED);
        }
        ts.forEachChild(node, visit);
      };
      visit(source);
    }
  }
  if (needed.size === 0) return "";
  const lines: string[] = [];
  for (const name of NATIVE_BUILTIN_ERRORS) {
    if (!needed.has(name)) continue;
    const className = builtinErrorBaseClass(name);
    if (name === "Error") {
      lines.push(
        `class ${className} {`,
        // The built-in's index: a native error (\`new TypeError(m)\`) is not an
        // instance of this class, its index says which built-in made it.
        `  static __ntsc_builtin_index = ${builtinErrorIndex(name)};`,
        `  message: string;`,
        `  name: string;`,
        `  constructor(message?: string) {`,
        `    this.message = message === undefined ? "" : "" + message;`,
        `    this.name = "Error";`,
        `  }`,
        `}`,
      );
    } else if (name === "AggregateError") {
      lines.push(
        `class ${className} extends ${builtinErrorBaseClass("Error")} {`,
        `  static __ntsc_builtin_index = ${builtinErrorIndex(name)};`,
        `  errors: unknown[];`,
        `  constructor(errors: unknown[], message?: string) {`,
        `    super(message);`,
        `    this.name = "AggregateError";`,
        `    this.errors = errors;`,
        `  }`,
        `}`,
      );
    } else if (name === SUPPRESSED) {
      lines.push(
        `class ${className} extends ${builtinErrorBaseClass("Error")} {`,
        `  static __ntsc_builtin_index = ${builtinErrorIndex(name)};`,
        `  error: unknown;`,
        `  suppressed: unknown;`,
        `  constructor(error: unknown, suppressed: unknown, message?: string) {`,
        `    super(message);`,
        `    this.name = "${SUPPRESSED}";`,
        `    this.error = error;`,
        `    this.suppressed = suppressed;`,
        `  }`,
        `}`,
      );
    } else {
      lines.push(
        `class ${className} extends ${builtinErrorBaseClass("Error")} {`,
        `  static __ntsc_builtin_index = ${builtinErrorIndex(name)};`,
        `  constructor(message?: string) {`,
        `    super(message);`,
        `    this.name = "${name}";`,
        `  }`,
        `}`,
      );
    }
  }
  if (constructorOf) {
    // An own `constructor` key wins (a header named so); then a class
    // instance's class; then a native error's built-in base class, most
    // specific first. Other values have no class here.
    lines.push(
      `function ${CONSTRUCTOR_OF_FUNCTION}(value: unknown): unknown {`,
      `  if (value === null || value === undefined) throw new TypeError("Cannot read properties of " + value + " (reading 'constructor')");`,
      `  if (typeof value !== "object") return undefined;`,
      `  const record = value as Record<string, unknown>;`,
      `  if ("constructor" in record) return record["constructor"];`,
      `  const own = record["__class"];`,
      `  if (own !== undefined) return own;`,
      ...NATIVE_BUILTIN_ERRORS.filter((name) => name !== "Error" && name !== SUPPRESSED).map(
        (name) => `  if (value instanceof ${name}) return ${builtinErrorBaseClass(name)};`,
      ),
      `  if (value instanceof Error) return ${builtinErrorBaseClass("Error")};`,
      `  return undefined;`,
      `}`,
    );
  }
  return lines.join("\n");
}
