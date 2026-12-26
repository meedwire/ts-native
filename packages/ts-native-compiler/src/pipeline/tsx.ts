import ts from "typescript";
import { componentCallExport, reactiveChildExports } from "./workspace-modules.ts";

/** Names of the compiler for what a file has of its JSX runtime. */
export const JSX_RUNTIME_PREFIX = "__ntsc_jsx_runtime_";
export const JSX_RUNTIME_JSX_NAME = "__ntsc_jsx_runtime_jsx";
export const JSX_RUNTIME_JSXS_NAME = "__ntsc_jsx_runtime_jsxs";
export const JSX_RUNTIME_FRAGMENT_NAME = "__ntsc_jsx_runtime_Fragment";
export const JSX_RUNTIME_REACTIVE_NAME = "__ntsc_jsx_runtime_reactive";
export const JSX_RUNTIME_COMPONENT_NAME = "__ntsc_jsx_runtime_component";

/** The runtime of the files that import none and have one from their tsconfig.json (`jsx-runtime-import.ts`). */
const automaticRuntimes = new WeakMap<ts.SourceFile, string>();
export function noteAutomaticJsxRuntime(source: ts.SourceFile, runtime: string): void { automaticRuntimes.set(source, runtime); }
export function automaticJsxRuntime(source: ts.SourceFile): boolean { return automaticRuntimes.has(source); }

export interface TsxRuntimeBindings {
  moduleSpecifier: string | null;
  jsxLocalName: string | null;
  jsxsLocalName: string | null;
  fragmentLocalName: string | null;
  reactiveLocalName: string | null;
  errors: string[];
}

function getSourcePrefix(sourceFile: ts.SourceFile): string {
  const firstStatementStart =
    sourceFile.statements.length > 0
      ? sourceFile.statements[0]!.getStart(sourceFile)
      : sourceFile.text.length;
  return sourceFile.text.slice(0, firstStatementStart);
}

export function isTsxSourceFile(sourceFile: ts.SourceFile): boolean {
  return sourceFile.fileName.endsWith(".tsx");
}

export function sourceFileContainsJsx(sourceFile: ts.SourceFile): boolean {
  let found = false;
  const visit = (node: ts.Node): void => {
    if (found) return;
    if (
      ts.isJsxElement(node) ||
      ts.isJsxSelfClosingElement(node) ||
      ts.isJsxFragment(node)
    ) {
      found = true;
      return;
    }
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  return found;
}

export function jsxExpressionContainsReactiveGetCall(expression: ts.Expression): boolean {
  let found = false;
  const visit = (node: ts.Node): void => {
    if (found) return;
    if (ts.isFunctionDeclaration(node) || ts.isFunctionExpression(node) || ts.isArrowFunction(node)) return;
    if (
      ts.isCallExpression(node) &&
      ts.isPropertyAccessExpression(node.expression) &&
      node.expression.name.text === "get"
    ) {
      found = true;
      return;
    }
    ts.forEachChild(node, visit);
  };
  visit(expression);
  return found;
}

function isIntrinsicJsxTagName(tagName: ts.JsxTagNameExpression): boolean {
  return ts.isIdentifier(tagName) && /^[a-z]/.test(tagName.text);
}

// A component that forwards children can opt into the same lazy expressions
// as an intrinsic. Keep ordinary component arguments eager.
const reactiveBindings = new WeakMap<ts.SourceFile, Set<string>>();

export function forwardsReactiveChildren(file: ts.SourceFile, tag: ts.JsxTagNameExpression): boolean {
  if (!ts.isIdentifier(tag)) return false;
  let names = reactiveBindings.get(file);
  if (!names) {
    names = new Set<string>();
    for (const statement of file.statements) {
      if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier)) continue;
      const clause = statement.importClause;
      const bindings = clause?.namedBindings;
      if (clause?.isTypeOnly || !bindings || !ts.isNamedImports(bindings)) continue;
      const exports = reactiveChildExports(statement.moduleSpecifier.text, file.fileName);
      for (const binding of bindings.elements) {
        if (!binding.isTypeOnly && exports.includes(binding.propertyName?.text ?? binding.name.text)) {
          names.add(binding.name.text);
        }
      }
    }
    reactiveBindings.set(file, names);
  }
  return names.has(tag.text);
}

export function isComponentTagName(tagName: ts.JsxTagNameExpression): boolean {
  return ts.isIdentifier(tagName) && /^[A-Z]/.test(tagName.text) && tagName.text !== "Fragment";
}

// The export of the JSX runtime of a file that its components go through, if the runtime declares one.
const componentCalls = new WeakMap<ts.SourceFile, { name: string | undefined }>();
export function componentCallOf(file: ts.SourceFile): string | undefined {
  const known = componentCalls.get(file);
  if (known) return known.name;
  const specifier = readTsxRuntimeBindings(file).moduleSpecifier;
  const name = specifier === null ? undefined : componentCallExport(specifier, file.fileName);
  componentCalls.set(file, { name });
  return name;
}

export function sourceFileHasComponents(file: ts.SourceFile): boolean {
  let found = false;
  const visit = (node: ts.Node): void => {
    if (found) return;
    if ((ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) && isComponentTagName(node.tagName)) { found = true; return; }
    ts.forEachChild(node, visit);
  };
  visit(file);
  return found;
}

function jsxExpressionNeedsReactive(child: ts.JsxChild): boolean {
  return ts.isJsxExpression(child) &&
    child.expression !== undefined &&
    jsxExpressionContainsReactiveGetCall(child.expression);
}

function jsxValueAttributeNeedsReactive(attributes: ts.JsxAttributes): boolean {
  for (const attr of attributes.properties) {
    if (ts.isJsxSpreadAttribute(attr)) continue;
    if (attr.name.text !== "value") continue;
    const initializer = attr.initializer;
    if (!initializer || !ts.isJsxExpression(initializer) || !initializer.expression) continue;
    if (jsxExpressionContainsReactiveGetCall(initializer.expression)) return true;
  }
  return false;
}

export function sourceFileNeedsJsxReactive(sourceFile: ts.SourceFile): boolean {
  let found = false;
  const visit = (node: ts.Node): void => {
    if (found) return;
    if (ts.isJsxElement(node)) {
      const intrinsic = isIntrinsicJsxTagName(node.openingElement.tagName);
      if (intrinsic || forwardsReactiveChildren(sourceFile, node.openingElement.tagName)) {
        if (intrinsic && jsxValueAttributeNeedsReactive(node.openingElement.attributes)) {
          found = true;
          return;
        }
        for (const child of node.children) {
          if (jsxExpressionNeedsReactive(child)) {
            found = true;
            return;
          }
        }
      }
    } else if (ts.isJsxSelfClosingElement(node)) {
      if (
        isIntrinsicJsxTagName(node.tagName) &&
        jsxValueAttributeNeedsReactive(node.attributes)
      ) {
        found = true;
        return;
      }
    } else if (ts.isJsxFragment(node)) {
      for (const child of node.children) {
        if (jsxExpressionNeedsReactive(child)) {
          found = true;
          return;
        }
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  return found;
}

function addUniqueBinding(
  currentModuleSpecifier: string | null,
  nextModuleSpecifier: string,
  currentLocalName: string | null,
  nextLocalName: string,
  importedName: string,
  errors: string[],
): { moduleSpecifier: string | null; localName: string | null } {
  let moduleSpecifier = currentModuleSpecifier;
  let localName = currentLocalName;

  if (moduleSpecifier && moduleSpecifier !== nextModuleSpecifier) {
    errors.push(
      `bindings TSX devem vir do mesmo módulo runtime; conflito em ${importedName}`,
    );
    return { moduleSpecifier, localName };
  }

  moduleSpecifier = nextModuleSpecifier;

  if (localName && localName !== nextLocalName) {
    errors.push(
      `binding TSX duplicado/conflitante para ${importedName}`,
    );
    return { moduleSpecifier, localName };
  }

  localName = nextLocalName;
  return { moduleSpecifier, localName };
}

export function readTsxRuntimeBindings(sourceFile: ts.SourceFile): TsxRuntimeBindings {
  const errors: string[] = [];
  const prefix = getSourcePrefix(sourceFile);

  if (/@jsxImportSource\b/.test(prefix)) {
    errors.push("pragma @jsxImportSource não é suportado; diga jsxImportSource no tsconfig.json");
  }
  if (/@jsx(?!ImportSource)\b/.test(prefix)) {
    errors.push("pragma @jsx clássico não é suportado; use imports explícitos do runtime JSX");
  }
  if (/@jsxFrag\b/.test(prefix)) {
    errors.push("pragma @jsxFrag não é suportado; use imports explícitos do runtime JSX");
  }
  if (/@jsxRuntime\b/.test(prefix)) {
    errors.push("pragma @jsxRuntime não é suportado; use imports explícitos do runtime JSX");
  }

  let moduleSpecifier: string | null = null;
  let jsxLocalName: string | null = null;
  let jsxsLocalName: string | null = null;
  let fragmentLocalName: string | null = null;
  let reactiveLocalName: string | null = null;

  // Then a `Fragment` from another module is a component like any other.
  const automatic = automaticRuntimes.get(sourceFile);
  if (automatic !== undefined) return { moduleSpecifier: automatic, jsxLocalName: null, jsxsLocalName: null, fragmentLocalName: null, reactiveLocalName: null, errors };
  for (const stmt of sourceFile.statements) {
    if (!ts.isImportDeclaration(stmt)) continue;
    if (!ts.isStringLiteral(stmt.moduleSpecifier)) continue;
    const clause = stmt.importClause;
    if (!clause || clause.isTypeOnly) continue;
    const bindings = clause.namedBindings;
    if (!bindings || !ts.isNamedImports(bindings)) continue;

    for (const element of bindings.elements) {
      if (element.isTypeOnly) continue;
      const importedName = element.propertyName?.text ?? element.name.text;
      const localName = element.name.text;
      if (
        importedName !== "jsx" &&
        importedName !== "jsxs" &&
        importedName !== "Fragment" &&
        importedName !== "reactive"
      ) {
        continue;
      }

      const next = addUniqueBinding(
        moduleSpecifier,
        stmt.moduleSpecifier.text,
        importedName === "jsx"
          ? jsxLocalName
          : importedName === "jsxs"
            ? jsxsLocalName
            : importedName === "Fragment"
              ? fragmentLocalName
              : reactiveLocalName,
        localName,
        importedName,
        errors,
      );
      moduleSpecifier = next.moduleSpecifier;
      if (importedName === "jsx") {
        jsxLocalName = next.localName;
      } else if (importedName === "jsxs") {
        jsxsLocalName = next.localName;
      } else if (importedName === "Fragment") {
        fragmentLocalName = next.localName;
      } else {
        reactiveLocalName = next.localName;
      }
    }
  }

  return {
    moduleSpecifier,
    jsxLocalName,
    jsxsLocalName,
    fragmentLocalName,
    reactiveLocalName,
    errors,
  };
}
