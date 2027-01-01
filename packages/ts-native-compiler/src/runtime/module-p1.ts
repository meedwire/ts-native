/**
 * P2 module preparation: dependency ordering, syntax validation and import binding prelude.
 */
import { builtinModules } from "node:module";
import { dirname, relative, resolve } from "path";
import { isNamedDeclaration } from "../parser/enum.ts";
import ts from "typescript";
import {
  JSX_RUNTIME_FRAGMENT_NAME,
  automaticJsxRuntime,
  JSX_RUNTIME_JSX_NAME,
  JSX_RUNTIME_JSXS_NAME,
  JSX_RUNTIME_REACTIVE_NAME,
  JSX_RUNTIME_COMPONENT_NAME,
  componentCallOf,
  sourceFileHasComponents,
  readTsxRuntimeBindings,
  sourceFileContainsJsx,
  sourceFileNeedsJsxReactive,
} from "../pipeline/tsx.ts";
import {
  findProjectRoot,
  packageNameOf,
  resolveCompilerModule,
} from "../pipeline/workspace-modules.ts";
import { defaultExportBindingName } from "./default-export.ts";
import { isErasedExport, isErasedImport } from "./erased-names.ts";

export interface ModuleP1Preparation {
  orderedSources: ts.SourceFile[];
  importAliasSourceByFile: Map<string, string>;
  exportMapByFile: Map<string, Map<string, string>>;
}

interface RuntimeImportEdge {
  from: ts.SourceFile;
  specifier: string;
  node: ts.Node;
}

/** An import of a value from a module that has no TypeScript code. */
export interface MissingCode {
  specifier: string;
  importer: string;
  message: string;
}

/** All of them at once: who has two packages to replace learns it in one go. */
export class MissingCodeError extends Error {
  constructor(readonly missing: readonly MissingCode[]) {
    super(missing.map((one) => one.message).join("\n"));
  }
}

function isNativeModule(specifier: string): boolean {
  return specifier.startsWith("native:");
}

function hasRuntimeImportBindings(clause: ts.ImportClause | undefined, checker: ts.TypeChecker): boolean {
  if (!clause) return true; // import "./module" runs the module for its side effects.
  if (clause.isTypeOnly) return false;
  const { name, namedBindings } = clause;
  if (name && !isErasedImport(name, checker) || !name && !namedBindings) return true;
  if (!namedBindings) return false;
  if (ts.isNamespaceImport(namedBindings)) return !isErasedImport(namedBindings.name, checker);
  const bindings = namedBindings.elements;
  return bindings.length === 0 || bindings.some((binding) => !binding.isTypeOnly && !isErasedImport(binding.name, checker));
}

function hasRuntimeExportBindings(declaration: ts.ExportDeclaration, checker: ts.TypeChecker): boolean {
  if (declaration.isTypeOnly) return false;
  const bindings = declaration.exportClause;
  if (!bindings || !ts.isNamedExports(bindings)) return true;
  return bindings.elements.length === 0 || bindings.elements.some((binding) => !binding.isTypeOnly && !isErasedExport(binding, checker));
}

function getNodeLoc(node: ts.Node, sourceFile: ts.SourceFile): string {
  const { line, character } = sourceFile.getLineAndCharacterOfPosition(
    node.getStart(sourceFile),
  );
  return `${sourceFile.fileName}:${line + 1}:${character + 1}`;
}

function describeImportContext(
  edge: RuntimeImportEdge,
  label: string,
  extra?: string,
): string {
  const loc = getNodeLoc(edge.node, edge.from);
  const suffix = extra ? ` ${extra}` : "";
  return `[module] ${label} "${edge.specifier}" (${loc})${suffix}`;
}

/** `import "fs"`, `import "node:fs"`: the modules of Node have the same names here, after `native:`. */
function insteadOfNodeModule(specifier: string, checker: ts.TypeChecker): string | undefined {
  const name = specifier.replace(/^node:/, "");
  if (specifier === name && !builtinModules.includes(name)) return undefined;
  const all = new Set(checker.getAmbientModules().map((module) => module.name.slice(1, -1)));
  const found = [name, name.split("/")[0]!].find((one) => all.has(`native:${one}`));
  return found === undefined ? ": este módulo do Node não existe no ts-native" : `: use "native:${found}"`;
}

/** Declaration name node -> name it takes after the cross-module collision rename. */
export type RenamedDeclarations = ReadonlyMap<ts.Node, string>;

/** The `ns` of `import * as ns` that an export gives: the module has no name of its own, the binding is what holds it. */
function namespaceImportOf(symbol: ts.Symbol, checker: ts.TypeChecker): ts.Identifier | undefined {
  let at: ts.Symbol | undefined = symbol;
  // The checker answers an alias it cannot take one step further with the alias itself.
  const seen = new Set<ts.Symbol>();
  while (at !== undefined && at.flags & ts.SymbolFlags.Alias && !seen.has(at)) {
    seen.add(at);
    const found = at.declarations?.find(ts.isNamespaceImport);
    if (found !== undefined) return checker.getAliasedSymbol(at).declarations?.some(ts.isSourceFile) ? found.name : undefined;
    at = checker.getImmediateAliasedSymbol(at);
  }
  return undefined;
}

function runtimeNameFromSymbol(
  symbol: ts.Symbol | undefined,
  checker: ts.TypeChecker,
  seen = new Set<ts.Symbol>(),
  renamed?: RenamedDeclarations,
): string | null {
  if (!symbol) return null;
  if (seen.has(symbol)) return null;
  seen.add(symbol);
  const namespaceName = namespaceImportOf(symbol, checker);
  if (namespaceName) return renamed?.get(namespaceName) ?? namespaceName.text;

  const target =
    symbol.flags & ts.SymbolFlags.Alias
      ? checker.getAliasedSymbol(symbol)
      : symbol;

  const decls = target.getDeclarations() ?? [];
  for (const decl of decls) {
    if (isNamedDeclaration(decl) && decl.name) {
      return renamed?.get(decl.name) ?? decl.name.text;
    }
    if ((ts.isVariableDeclaration(decl) || ts.isBindingElement(decl)) && ts.isIdentifier(decl.name)) {
      return renamed?.get(decl.name) ?? decl.name.text;
    }
    if (ts.isExportSpecifier(decl)) {
      const localSymbol = checker.getSymbolAtLocation(
        decl.propertyName ?? decl.name,
      );
      const localRuntimeName = runtimeNameFromSymbol(localSymbol, checker, seen, renamed);
      if (localRuntimeName) return localRuntimeName;
    }
    if (ts.isExportAssignment(decl) && !decl.isExportEquals) {
      // `export default name` is that binding; any other expression is stored
      // in the module's default binding by the lowering of the statement.
      if (ts.isIdentifier(decl.expression)) {
        const localRuntimeName = runtimeNameFromSymbol(
          checker.getSymbolAtLocation(decl.expression), checker, seen, renamed);
        if (localRuntimeName) return localRuntimeName;
      }
      return defaultExportBindingName(decl.getSourceFile());
    }
  }

  return null;
}

function resolveProgramRelativeImportSource(
  program: ts.Program,
  edge: RuntimeImportEdge,
): ts.SourceFile | null {
  if (!edge.specifier.startsWith(".") && !edge.specifier.startsWith("/")) return null;
  const base = edge.specifier.startsWith("/")
    ? edge.specifier
    : resolve(dirname(edge.from.fileName), edge.specifier);
  const candidates = new Set([
    ts.sys.resolvePath(base),
    ts.sys.resolvePath(`${base}.ts`),
    ts.sys.resolvePath(`${base}.tsx`),
    ts.sys.resolvePath(`${base}.mts`),
    ts.sys.resolvePath(`${base}.js`),
    ts.sys.resolvePath(`${base}.jsx`),
  ]);
  for (const source of program.getSourceFiles()) {
    if (source.isDeclarationFile) continue;
    if (candidates.has(ts.sys.resolvePath(source.fileName))) return source;
  }
  return null;
}

/** The import needs code to run, and what it resolves to has none that the compiler reads. */
function describeMissingCode(edge: RuntimeImportEdge, path: string, projectRoot: string): string {
  const name = packageNameOf(edge.specifier);
  const module = name === undefined ? `o módulo "${edge.specifier}"` : `o pacote "${name}"`;
  const file = relative(projectRoot, path);
  const why = /\.d\.[cm]?ts$/.test(path)
    ? `só tem declarações de tipo para o compilador (${file}); o código dele não está em TypeScript e não entraria no programa. Use \`import type\` se só os tipos interessam`
    : `é JavaScript (${file}), e o ts-native compila só TypeScript`;
  return describeImportContext(edge, `${module} ${why}: import de`);
}

function resolveRuntimeImportSource(
  program: ts.Program,
  edge: RuntimeImportEdge,
): ts.SourceFile {
  const programRelativeSource = resolveProgramRelativeImportSource(program, edge);
  if (programRelativeSource) return programRelativeSource;

  const projectRoot =
    findProjectRoot(edge.from.fileName) ??
    findProjectRoot(process.cwd()) ??
    process.cwd();
  const resolvedPath = resolveCompilerModule({
    moduleName: edge.specifier,
    containingFile: edge.from.fileName,
    compilerOptions: program.getCompilerOptions(),
    resolutionHost: ts.sys,
    projectRoot,
  })?.resolvedFileName;
  const resolvedSource = resolvedPath ? program.getSourceFile(resolvedPath) : undefined;
  if (!resolvedSource || resolvedSource.isDeclarationFile) {
    // A module written for the program (pipeline/system-modules.ts): only the program knows where it is.
    const asked = ts.isImportDeclaration(edge.node) || ts.isExportDeclaration(edge.node) ? edge.node.moduleSpecifier : undefined;
    const written = asked === undefined ? undefined : program.getTypeChecker().getSymbolAtLocation(asked)?.valueDeclaration;
    if (written !== undefined && ts.isSourceFile(written) && !written.isDeclarationFile) return written;
    if (resolvedPath === undefined) throw new Error(describeImportContext(edge, "import não resolvido", insteadOfNodeModule(edge.specifier, program.getTypeChecker())));
    throw new MissingCodeError([{ specifier: edge.specifier, importer: edge.from.fileName, message: describeMissingCode(edge, resolvedPath, projectRoot) }]);
  }

  return resolvedSource;
}

function collectRuntimeImportEdges(sourceFile: ts.SourceFile, checker: ts.TypeChecker): RuntimeImportEdge[] {
  const edges: RuntimeImportEdge[] = [];
  for (const stmt of sourceFile.statements) {
    if (ts.isImportDeclaration(stmt)) {
      const spec = stmt.moduleSpecifier;
      if (!ts.isStringLiteral(spec)) continue;
      if (isNativeModule(spec.text)) continue;
      if (!hasRuntimeImportBindings(stmt.importClause, checker)) continue;
      edges.push({
        from: sourceFile,
        specifier: spec.text,
        node: stmt,
      });
      continue;
    }
    if (ts.isExportDeclaration(stmt)) {
      const spec = stmt.moduleSpecifier;
      if (!spec || !ts.isStringLiteral(spec)) continue;
      if (isNativeModule(spec.text)) continue;
      if (!hasRuntimeExportBindings(stmt, checker)) continue;
      edges.push({
        from: sourceFile,
        specifier: spec.text,
        node: stmt,
      });
    }
  }

  return edges;
}

/** The modules of the program that `source` runs before itself. */
export function importedSources(program: ts.Program, source: ts.SourceFile): ts.SourceFile[] {
  return collectRuntimeImportEdges(source, program.getTypeChecker()).map((edge) => resolveRuntimeImportSource(program, edge));
}

function orderedRuntimeSourcesFromEntries(
  program: ts.Program,
  entrySourceFiles: readonly ts.SourceFile[],
): ts.SourceFile[] {
  const state = new Map<string, 0 | 1 | 2>();
  const stack: string[] = [];
  const ordered: ts.SourceFile[] = [];
  const missing: MissingCode[] = [];
  const sourceOf = (edge: RuntimeImportEdge): ts.SourceFile | undefined => {
    try {
      return resolveRuntimeImportSource(program, edge);
    } catch (error) {
      if (!(error instanceof MissingCodeError)) throw error;
      missing.push(...error.missing);
      return undefined;
    }
  };

  const visit = (sf: ts.SourceFile): void => {
    const key = sf.fileName;
    const st = state.get(key) ?? 0;
    if (st === 2) return;
    if (st === 1) {
      const cycleStart = stack.indexOf(key);
      const cyclePath =
        cycleStart >= 0
          ? [...stack.slice(cycleStart), key]
          : [...stack, key];
      throw new Error(
        `[module] ciclo de import não suportado no ts-native: ${cyclePath.join(" -> ")}`,
      );
    }

    state.set(key, 1);
    stack.push(key);

    for (const edge of collectRuntimeImportEdges(sf, program.getTypeChecker())) {
      const dep = sourceOf(edge);
      if (dep === undefined) continue;
      const depState = state.get(dep.fileName) ?? 0;
      if (depState === 1) {
        const cycleStart = stack.indexOf(dep.fileName);
        const cyclePath =
          cycleStart >= 0
            ? [...stack.slice(cycleStart), dep.fileName]
            : [...stack, dep.fileName];
        throw new Error(
          `${describeImportContext(edge, "ciclo de import não suportado no ts-native")} :: ${cyclePath.join(" -> ")}`,
        );
      }
      visit(dep);
    }

    stack.pop();
    state.set(key, 2);
    ordered.push(sf);
  };

  for (const entrySourceFile of entrySourceFiles) {
    visit(entrySourceFile);
  }
  if (missing.length > 0) throw new MissingCodeError(missing);
  return ordered;
}

function validateP2ExportSyntax(sourceFile: ts.SourceFile): void {
  for (const stmt of sourceFile.statements) {
    if (ts.isExportAssignment(stmt)) {
      if (stmt.isExportEquals) {
        throw new Error(
          `[module] "export =" não suportado no ts-native; use export default (${getNodeLoc(stmt, sourceFile)})`,
        );
      }
      continue;
    }

    if (ts.isExportDeclaration(stmt)) {
      // Types leave nothing in the program.
      if (stmt.isTypeOnly) continue;
      if (stmt.moduleSpecifier) {
        if (!stmt.exportClause) {
          throw new Error(
            `[module] export * from não suportado no ts-native (${getNodeLoc(stmt, sourceFile)})`,
          );
        }
        if (!ts.isNamedExports(stmt.exportClause)) {
          throw new Error(
            `[module] forma de re-export não suportada no ts-native (${getNodeLoc(stmt, sourceFile)})`,
          );
        }
        continue;
      }
      if (!stmt.exportClause || !ts.isNamedExports(stmt.exportClause)) {
        throw new Error(
          `[module] forma de export não suportada no ts-native (${getNodeLoc(stmt, sourceFile)})`,
        );
      }
      continue;
    }

    if (!ts.canHaveModifiers(stmt)) continue;
    const mods = ts.getModifiers(stmt);
    const hasExport = !!mods?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword);
    const hasDefault = !!mods?.some((m) => m.kind === ts.SyntaxKind.DefaultKeyword);
    if (!hasExport && !hasDefault) continue;

    if (hasDefault) {
      const isNamedFunctionDecl =
        ts.isFunctionDeclaration(stmt) && !!stmt.name;
      const isNamedClassDecl = ts.isClassDeclaration(stmt) && !!stmt.name;
      if (!isNamedFunctionDecl && !isNamedClassDecl) {
        throw new Error(
          `[module] ${ts.isClassDeclaration(stmt) ? "a classe" : "a função"} do \`export default\` precisa de um nome; escreva \`export default ${ts.isClassDeclaration(stmt) ? "class Nome { … }" : "function nome() { … }"}\` (${getNodeLoc(stmt, sourceFile)})`,
        );
      }
    }

    const allowed =
      isNamedDeclaration(stmt) ||
      ts.isVariableStatement(stmt) ||
      ts.isInterfaceDeclaration(stmt) ||
      ts.isTypeAliasDeclaration(stmt);
    if (!allowed) {
      throw new Error(
        `[module] export de ${ts.SyntaxKind[stmt.kind]} não suportado no ts-native (${getNodeLoc(stmt, sourceFile)})`,
      );
    }
  }
}

function buildExportMap(
  sourceFile: ts.SourceFile,
  checker: ts.TypeChecker,
  renamed?: RenamedDeclarations,
): Map<string, string> {
  const exportMap = new Map<string, string>();
  const moduleSymbol = checker.getSymbolAtLocation(sourceFile);
  if (!moduleSymbol) return exportMap;

  const exports = checker.getExportsOfModule(moduleSymbol);
  for (const exported of exports) {
    const runtimeName = runtimeNameFromSymbol(exported, checker, new Set<ts.Symbol>(), renamed);
    if (!runtimeName) continue;
    exportMap.set(exported.getName(), runtimeName);
  }
  return exportMap;
}

function isValidIdentifier(name: string): boolean {
  return ts.isIdentifierText(name, ts.ScriptTarget.Latest, ts.LanguageVariant.Standard);
}

function buildNamespaceLiteral(exportMap: Map<string, string>): string {
  if (exportMap.size === 0) return "{}";
  const entries = [...exportMap.entries()].sort(([a], [b]) => a.localeCompare(b));
  const props = entries.map(([exported, runtime]) => {
    const key = isValidIdentifier(exported) ? exported : JSON.stringify(exported);
    return `${key}: ${runtime}`;
  });
  return `{ ${props.join(", ")} }`;
}

/**
 * Export maps and import alias preludes of the program. After the cross-module
 * collision rename, `renamed` makes every prelude name the renamed declaration,
 * so an aliased import (`import { f as g }`) binds the right module's `f`.
 */
export function buildImportAliasPreludes(
  program: ts.Program,
  orderedSources: readonly ts.SourceFile[],
  renamed?: RenamedDeclarations,
  /** The modules that those of `orderedSources` import from, when there are others. */
  exporting: readonly ts.SourceFile[] = orderedSources,
  /** Writes also what nobody uses: the program changes while it runs, or who uses it is not in `orderedSources`. */
  unusedToo = false,
): Pick<ModuleP1Preparation, "importAliasSourceByFile" | "exportMapByFile"> {
  const checker = program.getTypeChecker();
  const exportMapByFile = new Map<string, Map<string, string>>();
  for (const sf of exporting) {
    exportMapByFile.set(sf.fileName, buildExportMap(sf, checker, renamed));
  }

  const importAliasSourceByFile = new Map<string, string>(), unused = unusedToo ? new Set<ts.Identifier>() : unusedNamespaces(orderedSources, checker);
  for (const sf of orderedSources) {
    const prelude = buildImportBindingPrelude(program, sf, exportMapByFile, unused, renamed).trim();
    if (prelude.length > 0) {
      importAliasSourceByFile.set(sf.fileName, prelude);
    }
  }
  return { importAliasSourceByFile, exportMapByFile };
}

/**
 * True when the declaration `local` resolves to is named `importedName` and the collision
 * rename plan gave it `runtimeName` (an `export { g as f }` is not that declaration's name).
 */
function isDeclarationRenamedByPlan(
  local: ts.Identifier,
  importedName: string,
  runtimeName: string,
  checker: ts.TypeChecker,
  renamed: RenamedDeclarations | undefined,
): boolean {
  if (!renamed) return false;
  const symbol = checker.getSymbolAtLocation(local);
  if (!symbol) return false;
  const target = symbol.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(symbol) : symbol;
  return (target.getDeclarations() ?? []).some((decl) =>
    (isNamedDeclaration(decl) || ts.isVariableDeclaration(decl) || ts.isBindingElement(decl)) &&
    decl.name !== undefined && ts.isIdentifier(decl.name) && decl.name.text === importedName &&
    renamed.get(decl.name) === runtimeName);
}

/** Whether a file uses the value of a name: its imports, what only exports it and the types do not. */
function usesName(sourceFile: ts.SourceFile, name: string): boolean {
  const visit = (node: ts.Node): boolean => {
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) return false;
    if (ts.isExportAssignment(node) && ts.isIdentifier(node.expression)) return false;
    // `extends ns.Base` is one of the types too, and it runs.
    if (ts.isTypeNode(node) && !ts.isExpressionWithTypeArguments(node)) return false;
    return ts.isIdentifier(node) && node.text === name || (ts.forEachChild(node, (child) => visit(child) || undefined) ?? false);
  };
  return visit(sourceFile);
}
/**
 * The `ns` of each `import * as ns` that its file only gives to others (`export default ns`) and that nobody takes: the object would hold everything
 * that the module exports, used or not. A library with a default for `import Library from` costs that only to who uses its value, not to who
 * names it in the types.
 */
function unusedNamespaces(sources: readonly ts.SourceFile[], checker: ts.TypeChecker): Set<ts.Identifier> {
  const unused = new Set<ts.Identifier>();
  for (const source of sources) {
    for (const stmt of source.statements) {
      const bindings = ts.isImportDeclaration(stmt) ? stmt.importClause?.namedBindings : undefined;
      if (bindings !== undefined && ts.isNamespaceImport(bindings) && !usesName(source, bindings.name.text)) unused.add(bindings.name);
    }
  }
  if (unused.size === 0) return unused;
  const take = (symbol: ts.Symbol | undefined, by?: { source: ts.SourceFile; name: string }): void => {
    const name = symbol && namespaceImportOf(symbol, checker);
    if (name && unused.has(name) && (by === undefined || usesName(by.source, by.name))) unused.delete(name);
  };
  // The object of a module that gives one holds it.
  const holders = (name: ts.Identifier, from: ts.Expression): void => {
    if (unused.has(name)) return;
    const held = checker.getSymbolAtLocation(from);
    if (held !== undefined) for (const exported of checker.getExportsOfModule(held)) take(exported);
  };
  for (let before = -1; before !== unused.size;) {
    before = unused.size;
    for (const source of sources) {
      for (const stmt of source.statements) {
        const clause = ts.isImportDeclaration(stmt) ? stmt.importClause : undefined;
        if (!ts.isImportDeclaration(stmt) || clause === undefined || clause.isTypeOnly) continue;
        if (clause.name) take(checker.getSymbolAtLocation(clause.name), { source, name: clause.name.text });
        const bindings = clause.namedBindings;
        if (bindings === undefined) continue;
        if (ts.isNamespaceImport(bindings)) holders(bindings.name, stmt.moduleSpecifier);
        else for (const one of bindings.elements) if (!one.isTypeOnly) take(checker.getSymbolAtLocation(one.name), { source, name: one.name.text });
      }
    }
  }
  return unused;
}

function buildImportBindingPrelude(
  program: ts.Program,
  sourceFile: ts.SourceFile,
  exportMapByFile: Map<string, Map<string, string>>,
  unused: ReadonlySet<ts.Identifier>,
  renamed?: RenamedDeclarations,
): string {
  const lines: string[] = [];
  const checker = program.getTypeChecker();
  // An import binding renamed by the cross-module collision plan binds its new name.
  const localNameOf = (node: ts.Identifier): string => renamed?.get(node) ?? node.text;
  const isUnused = (node: ts.Identifier): boolean => {
    const symbol = unused.size === 0 ? undefined : checker.getSymbolAtLocation(node), name = symbol && namespaceImportOf(symbol, checker);
    return name !== undefined && unused.has(name);
  };

  for (const stmt of sourceFile.statements) {
    if (!ts.isImportDeclaration(stmt)) continue;
    const spec = stmt.moduleSpecifier;
    if (!ts.isStringLiteral(spec)) continue;
    if (isNativeModule(spec.text)) continue;
    const clause = stmt.importClause;
    if (!clause || !hasRuntimeImportBindings(clause, checker)) continue;

    const edge: RuntimeImportEdge = {
      from: sourceFile,
      specifier: spec.text,
      node: stmt,
    };
    const importedSource = resolveRuntimeImportSource(program, edge);
    const exportMap = exportMapByFile.get(importedSource.fileName) ?? new Map();

    if (clause.name && !isUnused(clause.name) && !isErasedImport(clause.name, checker)) {
      const localName = localNameOf(clause.name);
      const runtimeName = exportMap.get("default");
      if (!runtimeName) {
        throw new Error(
          describeImportContext(
            edge,
            "default import sem default export no módulo de origem",
          ),
        );
      }
      if (localName !== runtimeName) {
        lines.push(`const ${localName} = ${runtimeName};`);
      }
    }

    const bindings = clause.namedBindings;
    if (!bindings) continue;

    if (ts.isNamespaceImport(bindings)) {
      if (unused.has(bindings.name) || isErasedImport(bindings.name, checker)) continue;
      lines.push(`const ${localNameOf(bindings.name)} = ${buildNamespaceLiteral(exportMap)};`);
      continue;
    }

    for (const el of bindings.elements) {
      if (el.isTypeOnly || isUnused(el.name) || isErasedImport(el.name, checker)) continue;
      const importedName = el.propertyName?.text ?? el.name.text;
      const localName = localNameOf(el.name);
      const runtimeName = exportMap.get(importedName);
      if (!runtimeName) {
        throw new Error(
          describeImportContext(
            edge,
            `binding de import não resolvido: ${importedName}`,
          ),
        );
      }
      // `import { f }` of a declaration the collision plan renamed: every reference
      // of this file already names the renamed declaration, so a `const f = f__m;`
      // would only declare a second top-level `f`, and the flat scope resolves a
      // homonymous native binding (`assert`) of ANOTHER module to this one, empty
      // until this module runs ("assert is not a function").
      const renamedDeclaration = el.propertyName === undefined &&
        isDeclarationRenamedByPlan(el.name, importedName, runtimeName, checker, renamed);
      if (localName !== runtimeName && !renamedDeclaration) {
        lines.push(`const ${localName} = ${runtimeName};`);
      }
    }
  }

  // Without JSX, a `Fragment` that the file imports is whatever its module says.
  if (!sourceFileContainsJsx(sourceFile)) return lines.join("\n");
  const jsxRuntimeBindings = readTsxRuntimeBindings(sourceFile);
  // Every file names the declaration of the runtime itself: what a file calls its import may be renamed, and there is one alias for all.
  const automatic = automaticJsxRuntime(sourceFile), componentCall = componentCallOf(sourceFile);
  const used: Array<[string, string]> = [];
  if (automatic || jsxRuntimeBindings.jsxLocalName) used.push(["jsx", JSX_RUNTIME_JSX_NAME]);
  if (automatic || jsxRuntimeBindings.jsxsLocalName) used.push(["jsxs", JSX_RUNTIME_JSXS_NAME]);
  if (automatic || jsxRuntimeBindings.fragmentLocalName) used.push(["Fragment", JSX_RUNTIME_FRAGMENT_NAME]);
  if (jsxRuntimeBindings.reactiveLocalName || sourceFileNeedsJsxReactive(sourceFile)) used.push(["reactive", JSX_RUNTIME_REACTIVE_NAME]);
  if (componentCall !== undefined && sourceFileHasComponents(sourceFile)) used.push([componentCall, JSX_RUNTIME_COMPONENT_NAME]);
  for (const [exported, internalName] of used) {
    if (!jsxRuntimeBindings.moduleSpecifier) break;
    const edge: RuntimeImportEdge = {
      from: sourceFile,
      specifier: jsxRuntimeBindings.moduleSpecifier,
      node: sourceFile,
    };
    const importedSource = resolveRuntimeImportSource(program, edge);
    const exportMap = exportMapByFile.get(importedSource.fileName) ?? new Map();
    const runtimeName = exportMap.get(exported);
    if (!runtimeName) {
      throw new Error(
        describeImportContext(edge, `runtime JSX sem export ${exported}`),
      );
    }
    if (runtimeName !== internalName) {
      lines.push(`const ${internalName} = ${runtimeName};`);
    }
  }

  return lines.join("\n");
}

/** The modules of the program in the order they run, from the entries that a compile gives. */
export function orderedProgramSources(program: ts.Program, entryPaths: readonly string[]): ts.SourceFile[] {
  return orderedRuntimeSourcesFromEntries(program, entryPaths.flatMap((path) => program.getSourceFile(path) ?? []));
}

/** What a module exports, written in a way that the modules of a program do not have. Throws. */
export function checkExports(sources: readonly ts.SourceFile[]): void { for (const source of sources) validateP2ExportSyntax(source); }

export function prepareModulesP1(
  program: ts.Program,
  entryPaths: readonly string[],
  unusedToo = false,
): ModuleP1Preparation {
  const entrySources: ts.SourceFile[] = [];
  for (const entryPath of entryPaths) {
    const normalizedEntry = ts.sys.resolvePath(entryPath);
    const entrySource = program
      .getSourceFiles()
      .find(
        (sf) =>
          !sf.isDeclarationFile &&
          ts.sys.resolvePath(sf.fileName) === normalizedEntry,
      );

    if (!entrySource) {
      throw new Error(`[module] entry não encontrado no programa: ${entryPath}`);
    }
    entrySources.push(entrySource);
  }

  const orderedSources = orderedRuntimeSourcesFromEntries(program, entrySources);
  for (const sf of orderedSources) {
    validateP2ExportSyntax(sf);
  }

  const { importAliasSourceByFile, exportMapByFile } = buildImportAliasPreludes(program, orderedSources, undefined, orderedSources, unusedToo);

  return {
    orderedSources,
    importAliasSourceByFile,
    exportMapByFile,
  };
}

export function prepareLocalModulesP1(
  program: ts.Program,
  entryPath: string,
  unusedToo = false,
): ModuleP1Preparation {
  return prepareModulesP1(program, [entryPath], unusedToo);
}
