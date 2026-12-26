/** Shared validation for the compiler's native function ABI annotation. */
import ts from "typescript";

/**
 * The `@abi` annotation only declares the value ABI now. A C ABI export is the
 * registration statement `abi.c(fn)` from `native:ffi`; `@abi("c")` was removed.
 */
export interface NativeAbiAnnotation {
  mode: "value";
  rawReturn: boolean;
  rawParams: boolean;
}

export interface NativeAnnotationSpan {
  fileName: string;
  start: number;
  end: number;
}

export function nativeAbiFunctionKey(node: ts.FunctionDeclaration): string {
  const source = node.getSourceFile();
  return `${source.fileName}:${node.getStart(source)}`;
}

export function nativeAbiRegistrationSiteKey(node: ts.ExpressionStatement): string {
  const source = node.getSourceFile();
  return `${source.fileName}:${node.getStart(source)}`;
}

function annotationLocalNames(source: ts.SourceFile): Set<string> {
  const names = new Set(["abi"]);
  for (const statement of source.statements) {
    if (!ts.isImportDeclaration(statement)) continue;
    const bindings = statement.importClause?.namedBindings;
    if (!bindings || !ts.isNamedImports(bindings)) continue;
    for (const specifier of bindings.elements) {
      if ((specifier.propertyName ?? specifier.name).text === "abi") names.add(specifier.name.text);
    }
  }
  return names;
}

// `import { abi } from "native:ffi"` (or an alias of it). Checked on the import
// itself because a feature runtime module is type-checked by its own program,
// which does not load the native declarations: there the alias resolves to
// nothing, but the specifier still names the module and the export.
function importsNativeAbi(symbol: ts.Symbol): boolean {
  return (symbol.declarations ?? []).some(declaration => {
    if (!ts.isImportSpecifier(declaration)) return false;
    const importDeclaration = declaration.parent.parent.parent;
    return (declaration.propertyName ?? declaration.name).text === "abi" &&
      ts.isStringLiteral(importDeclaration.moduleSpecifier) &&
      importDeclaration.moduleSpecifier.text === "native:ffi";
  });
}

function isNativeAbiSymbol(identifier: ts.Identifier, checker: ts.TypeChecker): boolean {
  let symbol = checker.getSymbolAtLocation(identifier);
  if (symbol && symbol.flags & ts.SymbolFlags.Alias) {
    if (importsNativeAbi(symbol)) return true;
    symbol = checker.getAliasedSymbol(symbol);
  }
  if (symbol?.name !== "abi") return false;
  return (symbol.declarations ?? []).some(declaration => {
    for (let node: ts.Node | undefined = declaration; node; node = node.parent) {
      if (ts.isModuleDeclaration(node) && ts.isStringLiteral(node.name) && node.name.text === "native:ffi") return true;
    }
    return false;
  });
}

/** Called by both the semantic boundary and lowering; throws for invalid metadata. */
export function readNativeAbiAnnotation(
  node: ts.Node,
  source: ts.SourceFile,
  checker?: ts.TypeChecker,
): { annotation: NativeAbiAnnotation; decorator: ts.Decorator } | null {
  const localNames = annotationLocalNames(source);
  let result: { annotation: NativeAbiAnnotation; decorator: ts.Decorator } | null = null;
  // Function decorators are a native dialect extension; canHaveDecorators is false.
  for (const decorator of ts.getDecorators(node as ts.HasDecorators) ?? []) {
    const call = decorator.expression;
    if (!ts.isCallExpression(call) || !ts.isIdentifier(call.expression) || !localNames.has(call.expression.text)) continue;
    if (checker && !isNativeAbiSymbol(call.expression, checker)) continue;
    const isTopLevel = node.parent === source || source.statements.includes(node as ts.Statement);
    if (!ts.isFunctionDeclaration(node) || !isTopLevel || !node.name || !node.body) {
      throw new Error('@abi exige uma função nomeada de topo com implementação');
    }
    if (result) throw new Error('uma função não pode declarar múltiplas annotations @abi');
    const modeArg = call.arguments[0];
    const modeText = modeArg && ts.isStringLiteral(modeArg) ? modeArg.text : null;
    if (modeText === "c") {
      throw new Error(`@abi("c") foi removido: registre a função com abi.c(${node.name.text}) logo depois da declaração`);
    }
    if (modeText !== "value") throw new Error('@abi(...) só aceita "value"; export da ABI C usa abi.c(nome)');
    let rawReturn = false;
    let rawParams = false;
    for (const flag of call.arguments.slice(1)) {
      const text = ts.isStringLiteral(flag) ? flag.text : null;
      if (text === "raw-return") rawReturn = true;
      else if (text === "raw-param") rawParams = true;
      else throw new Error('@abi(...) só aceita "raw-return" e "raw-param" como flags');
    }
    result = { annotation: { mode: "value", rawReturn, rawParams }, decorator };
  }
  return result;
}

export interface NativeAbiAnnotations {
  spans: NativeAnnotationSpan[];
  errors: string[];
  cFunctionKeys: Set<string>;
  registrationSites: Set<string>;
}

// An invalid @abi on the registered function is reported where the decorator
// is visited; here it only has to count as "annotated".
function hasNativeAbiAnnotation(node: ts.FunctionDeclaration, source: ts.SourceFile, checker: ts.TypeChecker): boolean {
  try {
    return readNativeAbiAnnotation(node, source, checker) !== null;
  } catch {
    return true;
  }
}

/** Only validated exact decorator nodes may cross TypeScript's placement boundary. */
export function collectNativeAbiAnnotations(program: ts.Program, sources: readonly ts.SourceFile[]): NativeAbiAnnotations {
  return collectNativeAbiAnnotationsWithChecker(program.getTypeChecker(), sources);
}

/** Same collection for sources checked by another program (feature runtime modules). */
export function collectNativeAbiAnnotationsWithChecker(
  checker: ts.TypeChecker,
  sources: readonly ts.SourceFile[],
): NativeAbiAnnotations {
  const spans: NativeAnnotationSpan[] = [];
  const errors: string[] = [];
  const cFunctionKeys = new Set<string>();
  const registrationSites = new Set<string>();
  for (const source of sources) {
    if (source.isDeclarationFile) continue;
    const visit = (node: ts.Node): void => {
      if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) &&
        node.expression.name.text === "c" && ts.isIdentifier(node.expression.expression) &&
        isNativeAbiSymbol(node.expression.expression, checker)) {
        const location = source.getLineAndCharacterOfPosition(node.getStart(source));
        const fail = (reason: string): void => {
          errors.push(`[native:abi] abi.c: ${reason} at ${source.fileName}:${location.line + 1}:${location.character + 1}`);
        };
        const statement = node.parent;
        if (!ts.isExpressionStatement(statement) || statement.parent !== source) {
          fail("exige statement de topo");
        } else if (node.arguments.length !== 1 || !ts.isIdentifier(node.arguments[0]) || node.typeArguments?.length) {
          fail("exige uma única referência direta a função nomeada");
        } else {
          let symbol = checker.getSymbolAtLocation(node.arguments[0]);
          if (symbol && symbol.flags & ts.SymbolFlags.Alias) symbol = checker.getAliasedSymbol(symbol);
          const declaration = symbol?.valueDeclaration;
          if (!declaration || !ts.isFunctionDeclaration(declaration) || !declaration.name || !declaration.body ||
            declaration.parent !== source) {
            fail("exige função nomeada de topo no mesmo módulo");
          } else if (hasNativeAbiAnnotation(declaration, source, checker)) {
            fail("não pode combinar registro abi.c com @abi");
          } else {
            const key = nativeAbiFunctionKey(declaration);
            if (cFunctionKeys.has(key)) fail("função registrada mais de uma vez");
            else {
              cFunctionKeys.add(key);
              registrationSites.add(nativeAbiRegistrationSiteKey(statement));
            }
          }
        }
      }
      if ((node as ts.Node & { modifiers?: ts.NodeArray<ts.ModifierLike> }).modifiers?.some(modifier => ts.isDecorator(modifier))) {
        try {
          const match = readNativeAbiAnnotation(node, source, checker);
          // TS1206 points to the first @ for the entire function modifier
          // group. A neighboring unsupported decorator must retain that error.
          if (match && ts.getDecorators(node as ts.HasDecorators)?.length === 1) {
            spans.push({ fileName: source.fileName, start: match.decorator.getStart(source), end: match.decorator.end });
          }
        } catch (error) {
          const location = source.getLineAndCharacterOfPosition(node.getStart(source));
          errors.push(`[native:abi] ${error instanceof Error ? error.message : String(error)} at ${source.fileName}:${location.line + 1}:${location.character + 1}`);
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(source);
  }
  return { spans, errors, cFunctionKeys, registrationSites };
}
