/**
 * Compiler diagnostics helpers used by pipeline orchestration.
 */
import ts from "typescript";
import { isNamedDeclaration } from "../parser/enum.ts";
import { dirname, resolve as resolvePath } from "path";
import type { NativeAnnotationSpan } from "../features/ffi/abi-annotation.ts";
import { nativeAbiFunctionKey } from "../features/ffi/abi-annotation.ts";
import type { Count } from "../progress.ts";
export { collectNativeAbiAnnotations, collectNativeAbiAnnotationsWithChecker } from "../features/ffi/abi-annotation.ts";

function isIgnoredTsDiagnostic(diag: ts.Diagnostic): boolean {
  const file = diag.file;
  if (!file) return false;
  if (file.isDeclarationFile) return true;
  const normalized = file.fileName.replaceAll("\\", "/");
  if (normalized.includes("/node_modules/")) return true;
  if (diag.code === 2307) {
    const msg = ts.flattenDiagnosticMessageText(diag.messageText, "\n");
    if (msg.includes("native:")) return true;
  }
  return false;
}

export function formatTsDiagnostic(diag: ts.Diagnostic): string {
  const message = ts.flattenDiagnosticMessageText(diag.messageText, "\n");
  if (!diag.file || typeof diag.start !== "number") {
    return `[ts] TS${diag.code}: ${message}`;
  }
  const { line, character } = diag.file.getLineAndCharacterOfPosition(diag.start);
  return `[ts] TS${diag.code}: ${message} at ${diag.file.fileName}:${line + 1}:${character + 1}`;
}

export function collectSyntacticErrors(
  program: ts.Program,
  sources: ts.SourceFile[],
): ts.Diagnostic[] {
  const seen = new Set<string>();
  const out: ts.Diagnostic[] = [];
  for (const sf of sources) {
    for (const diag of program.getSyntacticDiagnostics(sf)) {
      if (isIgnoredTsDiagnostic(diag)) continue;
      const key = `${diag.file?.fileName ?? ""}:${diag.start ?? -1}:${diag.code}:${ts.flattenDiagnosticMessageText(diag.messageText, "\n")}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(diag);
    }
  }
  return out;
}

export function collectSemanticHints(
  program: ts.Program,
  sources: ts.SourceFile[],
): ts.Diagnostic[] {
  const seen = new Set<string>();
  const out: ts.Diagnostic[] = [];
  for (const sf of sources) {
    for (const diag of program.getSemanticDiagnostics(sf)) {
      if (isIgnoredTsDiagnostic(diag)) continue;
      if (diag.category === ts.DiagnosticCategory.Error) continue;
      const key = `${diag.file?.fileName ?? ""}:${diag.start ?? -1}:${diag.code}:${ts.flattenDiagnosticMessageText(diag.messageText, "\n")}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(diag);
    }
  }
  return out;
}

/** Reject type violations before lowering, including in compiled library sources. */
export function collectSemanticErrors(
  program: ts.Program,
  sources: ts.SourceFile[],
  nativeAnnotationSpans: readonly NativeAnnotationSpan[] = [],
  count?: Count,
): ts.Diagnostic[] {
  const seen = new Set<string>();
  const errors: ts.Diagnostic[] = [];
  for (const [at, source] of sources.entries()) {
    count?.(at, sources.length);
    if (source.isDeclarationFile) continue;
    for (const diagnostic of program.getSemanticDiagnostics(source)) {
      if (diagnostic.category !== ts.DiagnosticCategory.Error) continue;
      if (diagnostic.code === 1206 && diagnostic.length === 1 && nativeAnnotationSpans.some(span =>
        span.fileName === diagnostic.file?.fileName && span.start === diagnostic.start && span.end > span.start)) continue;
      const key = `${diagnostic.file?.fileName ?? ""}:${diagnostic.start ?? -1}:${diagnostic.code}`;
      if (seen.has(key)) continue;
      seen.add(key);
      errors.push(diagnostic);
    }
  }
  return errors;
}

/**
 * Colisão de símbolo de topo entre módulos.
 *
 * O escopo de topo do emissor é GLOBAL e PLANO: `ctx.scope` (llvm/emitter/scope.ts)
 * é um Map com last-write-wins, e `program.ts` emite TODO o top-level antes de
 * TODAS as funções. Consequência medida: dois módulos com `const HDR` diferente
 * geram labels distintos (`allocVarSlot` numera), mas **todas as funções dos dois
 * módulos leem o slot do último** — miscompile silencioso, sem erro nenhum.
 * Para função a colisão pelo menos falha, mas só lá no assembler externo
 * ("symbol '_parse' is already defined"), sem dizer quais arquivos colidiram.
 *
 * Isto reporta os dois casos, com os dois arquivos, antes do emissor.
 *
 * AVISO, não erro: é uma rede nova sobre um compilador em produção. Promover a
 * erro depois de medir o falso-positivo no corpus inteiro.
 */
export interface TopLevelSymbolCollision {
  name: string;
  kind: "function" | "variable" | "class" | "import";
  files: string[];
  /** Of `files`, those where the name is an import binding, not a declaration. */
  importFiles?: string[];
  /** The bindings to rename are those of `native:` imports (collectNativeBindingCollisions). */
  native?: boolean;
}

export function collectTopLevelSymbolCollisions(
  sources: readonly ts.SourceFile[],
): TopLevelSymbolCollision[] {
  const byName = new Map<string, { kind: TopLevelSymbolCollision["kind"]; files: string[] }>();

  const record = (
    name: string,
    kind: TopLevelSymbolCollision["kind"],
    fileName: string,
  ): void => {
    const existing = byName.get(name);
    if (!existing) {
      byName.set(name, { kind, files: [fileName] });
      return;
    }
    // Mesmo arquivo declarando duas vezes é erro de TypeScript, não nosso.
    if (existing.files.includes(fileName)) return;
    existing.files.push(fileName);
  };

  // Import bindings (`import path from "native:path"` binds `path` at the top
  // level): name -> file -> what it binds. The same native export everywhere is
  // harmless (native bindings are bound before any module body); a different
  // export, a user-module binding, or a declaration of that name elsewhere is not.
  const importTargets = new Map<string, Map<string, string>>();
  const recordImport = (name: string, target: string, fileName: string): void => {
    let byFile = importTargets.get(name);
    if (!byFile) {
      byFile = new Map<string, string>();
      importTargets.set(name, byFile);
    }
    byFile.set(fileName, target);
  };

  for (const sourceFile of sources) {
    if (sourceFile.isDeclarationFile) continue;
    for (const statement of sourceFile.statements) {
      if (ts.isImportDeclaration(statement) && ts.isStringLiteral(statement.moduleSpecifier) &&
          statement.moduleSpecifier.text.startsWith("native:") && !statement.importClause?.isTypeOnly) {
        const featureId = statement.moduleSpecifier.text;
        const clause = statement.importClause;
        if (clause?.name) recordImport(clause.name.text, `${featureId}#default`, sourceFile.fileName);
        const named = clause?.namedBindings;
        if (named && ts.isNamespaceImport(named)) recordImport(named.name.text, `${featureId}#*`, sourceFile.fileName);
        if (named && ts.isNamedImports(named)) {
          for (const element of named.elements) {
            if (element.isTypeOnly) continue;
            recordImport(element.name.text, `${featureId}#${element.propertyName?.text ?? element.name.text}`, sourceFile.fileName);
          }
        }
        continue;
      }
      // A user-module import that becomes a top-level binding (the alias
      // prelude: `import { g as f }` is `const f = g;`, a default or a namespace
      // import) shares the flat top-level scope too: another module's own `f`
      // would read the alias (g calling g). A plain `import { g }` binds nothing.
      if (ts.isImportDeclaration(statement) && ts.isStringLiteral(statement.moduleSpecifier) &&
          !statement.importClause?.isTypeOnly) {
        const module = userModuleKey(sourceFile.fileName, statement.moduleSpecifier.text);
        const clause = statement.importClause;
        if (clause?.name) recordImport(clause.name.text, `${module}#default`, sourceFile.fileName);
        const named = clause?.namedBindings;
        if (named && ts.isNamespaceImport(named)) recordImport(named.name.text, `${module}#*`, sourceFile.fileName);
        if (named && ts.isNamedImports(named)) {
          for (const element of named.elements) {
            if (element.isTypeOnly || !element.propertyName || element.propertyName.text === element.name.text) continue;
            recordImport(element.name.text, `${module}#${element.propertyName.text}`, sourceFile.fileName);
          }
        }
        continue;
      }
      if (ts.isFunctionDeclaration(statement) && statement.name) {
        record(statement.name.text, "function", sourceFile.fileName);
        continue;
      }
      // A class lowers to a top-level binding of its name: two homonymous
      // classes would make every `new C()` construct the last one.
      if ((ts.isClassDeclaration(statement) || ts.isEnumDeclaration(statement)) && statement.name) {
        record(statement.name.text, "class", sourceFile.fileName);
        continue;
      }
      if (!ts.isVariableStatement(statement)) continue;
      for (const { text } of boundNames(statement)) record(text, "variable", sourceFile.fileName);
    }
  }

  const collisions: TopLevelSymbolCollision[] = [];
  for (const [name, entry] of byName) {
    // A declaration also collides with another module's import binding of its
    // name: renaming the declaration (the plan only renames declarations)
    // leaves the import binding alone.
    const importFiles = [...(importTargets.get(name)?.keys() ?? [])].filter((file) => !entry.files.includes(file));
    if (entry.files.length + importFiles.length < 2) continue;
    collisions.push({ name, kind: entry.kind, files: [...entry.files, ...importFiles], importFiles });
  }
  for (const [name, byFile] of importTargets) {
    if (byName.has(name) || byFile.size < 2) continue;
    // The same native export everywhere is harmless: native bindings are
    // hoisted before every module body. A user-module binding is a prelude
    // `const` run at the start of its own module's body: with one shared slot,
    // a function of an earlier module read the binding of a later one, still
    // unset during the earlier module's body, even for the same target.
    const targets = new Set(byFile.values());
    if (targets.size < 2 && [...targets][0]!.startsWith("native:")) continue;
    collisions.push({ name, kind: "import", files: [...byFile.keys()], importFiles: [...byFile.keys()] });
  }
  return collisions;
}

/**
 * Plano de renomeação de símbolos de topo que COLIDEM entre módulos.
 *
 * Renomeia só o que colide. Símbolo que não colide fica byte-a-byte igual — é o
 * que mantém o raio de explosão pequeno num compilador com histórico de
 * miscompile silencioso.
 *
 * As referências são resolvidas pelo TYPE CHECKER, não por texto: um `HDR`
 * importado de outro módulo resolve para o símbolo declarado lá e recebe o mesmo
 * nome novo. É o caso que a reescrita textual erraria.
 *
 * RECUSA renomear (e aí a colisão continua sendo erro, não vira rename errado)
 * quando o nome é alcançado por STRING ou por ABI, porque nesses casos o vínculo
 * não passa pelo checker:
 *   - declaração com decorator (`@abi("value")`, `@jni(...)`) ou registrada com `abi.c(fn)` — nome vira símbolo literal
 *   - nome citado em `foreign.symbolAddress("...")` / `addressOf`
 *   - nome com prefixo reservado de ABI de plataforma ou do runtime
 *   - binding de import nativo que a feature baixa pelo nome local (collectNativeBindingCollisions)
 * Binding de import de módulo do usuário (namespace, default, alias) é
 * renomeado por módulo: o prelúdio `const` é regerado com o nome novo.
 */
const ABI_RESERVED_NAME = /^(Java_|JNI_OnLoad$|ntsc_|__ntsc_)/;

export interface TopLevelRenamePlan {
  /** chave `${arquivo}:${posicaoInicial}` -> nome novo */
  renames: Map<string, string>;
  /** no do nome da declaracao renomeada -> nome novo (regera os preludios de import) */
  renamedDeclarations: Map<ts.Node, string>;
  /** colisões que NÃO puderam ser renomeadas, com o porquê */
  refused: Array<{ collision: TopLevelSymbolCollision; reason: string }>;
}

/** The imported module as one key from any importer: relative specifiers resolved, extension dropped. */
function userModuleKey(importer: string, specifier: string): string {
  if (!specifier.startsWith(".")) return specifier;
  return resolvePath(dirname(importer), specifier).replace(/\.(tsx?|mts|cts|jsx?|mjs|cjs)$/, "");
}

/** What an identifier reads: in `{ value }` its own symbol is the new property, not the binding. */
function referencedSymbol(checker: ts.TypeChecker, node: ts.Identifier): ts.Symbol | undefined {
  return ts.isShorthandPropertyAssignment(node.parent) && node.parent.name === node
    ? checker.getShorthandAssignmentValueSymbol(node.parent)
    : checker.getSymbolAtLocation(node);
}

/** The declaration's own symbol, through import aliases. */
function targetSymbol(checker: ts.TypeChecker, node: ts.Identifier): ts.Symbol | undefined {
  const symbol = checker.getSymbolAtLocation(node);
  return symbol && (symbol.flags & ts.SymbolFlags.Alias) !== 0 ? checker.getAliasedSymbol(symbol) : symbol;
}

/** What says one file from the others in a name: the end of its path, as long as it takes to be of that file only. */
function moduleTags(sources: readonly ts.SourceFile[]): (fileName: string) => string {
  const files = [...new Set(sources.map((source) => source.fileName))], tagOf = new Map<string, string>();
  const tagged = (file: string, parts: number): string => file.replace(/\.[cm]?[jt]sx?$/, "").split("/").slice(-parts).join("_").replace(/[^A-Za-z0-9_]/g, "_");
  let left = files;
  for (let parts = 2; left.length > 0; parts += 1) {
    const taken = new Map<string, number>();
    for (const tag of tagOf.values()) taken.set(tag, 2);
    for (const file of left) taken.set(tagged(file, parts), (taken.get(tagged(file, parts)) ?? 0) + 1);
    const last = left.every((file) => parts > file.split("/").length);
    const again: string[] = [];
    for (const file of left) {
      const tag = tagged(file, parts);
      if (taken.get(tag) === 1) tagOf.set(file, tag);
      // `a-b.ts` and `a_b.ts` are one tag whatever the length.
      else if (last) tagOf.set(file, `${tag}_${String(files.indexOf(file))}`);
      else again.push(file);
    }
    left = again;
  }
  return (fileName) => {
    const tag = tagOf.get(fileName);
    if (tag === undefined) throw new Error(`[lower] arquivo fora do programa: ${fileName}`);
    return tag;
  };
}

/**
 * Nomes citados como string em symbolAddress/addressOf: vínculo fora do checker. Um identificador, o checker sabe de quem é:
 * `ofIdentifier` diz qual nome ele prende, se prender algum. Um método do programa que só tem o mesmo nome (`routes.addressOf(name)`) não é o do FFI:
 * `isOwn` diz que é dele.
 */
function collectStringReferencedNames(
  sources: readonly ts.SourceFile[],
  ofIdentifier: (node: ts.Identifier) => string | undefined = (node) => node.text,
  isOwn: (method: ts.Identifier) => boolean = () => false,
): Set<string> {
  const names = new Set<string>();
  for (const sourceFile of sources) {
    if (sourceFile.isDeclarationFile) continue;
    const visit = (node: ts.Node): void => {
      if (ts.isCallExpression(node)) {
        const callee = node.expression;
        const method = ts.isPropertyAccessExpression(callee) && ts.isIdentifier(callee.name) ? callee.name : undefined;
        if (method !== undefined && (method.text === "symbolAddress" || method.text === "addressOf") && !isOwn(method)) {
          for (const argument of node.arguments) {
            if (ts.isStringLiteral(argument)) names.add(argument.text);
            const held = ts.isIdentifier(argument) ? ofIdentifier(argument) : undefined;
            if (held !== undefined) names.add(held);
          }
        }
      }
      ts.forEachChild(node, visit);
    };
    ts.forEachChild(sourceFile, visit);
  }
  return names;
}

/** Every name a statement of variables declares, those inside `{ a, b: [c] }` too: each is a binding of the scope of its own. */
function boundNames(statement: ts.VariableStatement): ts.Identifier[] {
  const inside = (name: ts.BindingName): ts.Identifier[] => ts.isIdentifier(name) ? [name]
    : name.elements.flatMap((element) => ts.isOmittedExpression(element) ? [] : inside(element.name));
  return statement.declarationList.declarations.flatMap((declaration) => inside(declaration.name));
}

function declarationsOf(
  sourceFile: ts.SourceFile,
  name: string,
  cFunctionKeys: ReadonlySet<string>,
): Array<{ nameNode: ts.Identifier; hasAbiExport: boolean }> {
  const found: Array<{ nameNode: ts.Identifier; hasAbiExport: boolean }> = [];
  for (const statement of sourceFile.statements) {
    if (ts.isFunctionDeclaration(statement) && statement.name?.text === name) {
      const modifiers = ts.canHaveDecorators(statement) ? ts.getDecorators(statement) : undefined;
      found.push({ nameNode: statement.name, hasAbiExport: (modifiers?.length ?? 0) > 0 || cFunctionKeys.has(nativeAbiFunctionKey(statement)) });
      continue;
    }
    if (ts.isEnumDeclaration(statement) && statement.name.text === name) found.push({ nameNode: statement.name, hasAbiExport: false });
    if (ts.isClassDeclaration(statement) && statement.name?.text === name) {
      // `@jni.class(...)` binds the name to a JVM class: never renamed.
      const decorators = ts.canHaveDecorators(statement) ? ts.getDecorators(statement) : undefined;
      found.push({ nameNode: statement.name, hasAbiExport: (decorators?.length ?? 0) > 0 });
      continue;
    }
    if (!ts.isVariableStatement(statement)) continue;
    for (const nameNode of boundNames(statement)) if (nameNode.text === name) found.push({ nameNode, hasAbiExport: false });
  }
  return found;
}

/**
 * The bindings named `name` that a file's user-module imports put in the
 * top-level prelude (`import { g as f }`, a default or a namespace import):
 * they are renamed per module like a declaration, the prelude rebuilt with the
 * new name. A plain `import { g }` binds nothing.
 */
function importBindingsOf(sourceFile: ts.SourceFile, name: string, native: boolean): ts.Identifier[] {
  const found: ts.Identifier[] = [];
  for (const statement of sourceFile.statements) {
    if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier)) continue;
    if (statement.moduleSpecifier.text.startsWith("native:") !== native) continue;
    const clause = statement.importClause;
    if (!clause || clause.isTypeOnly) continue;
    if (clause.name?.text === name) found.push(clause.name);
    const named = clause.namedBindings;
    if (named && ts.isNamespaceImport(named) && named.name.text === name) found.push(named.name);
    if (named && ts.isNamedImports(named)) {
      for (const element of named.elements) {
        if (element.isTypeOnly || element.name.text !== name) continue;
        // `import { f }` of a user module is the declaration itself, renamed with it.
        if (native || (element.propertyName && element.propertyName.text !== name)) found.push(element.name);
      }
    }
  }
  return found;
}

interface NativeBinding {
  name: ts.Identifier;
  module: string;
  /** `default`, `*` for the whole module, or the name of the export. */
  exported: string;
}

/** What the `native:` imports of a file bind at its top level. */
function nativeBindingsOf(sourceFile: ts.SourceFile): NativeBinding[] {
  return sourceFile.statements.flatMap((statement): NativeBinding[] => {
    if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier)) return [];
    const module = statement.moduleSpecifier.text, clause = statement.importClause, bound = clause?.namedBindings;
    if (!module.startsWith("native:") || !clause || clause.isTypeOnly) return [];
    const found: NativeBinding[] = clause.name ? [{ name: clause.name, module, exported: "default" }] : [];
    if (bound && ts.isNamespaceImport(bound)) found.push({ name: bound.name, module, exported: "*" });
    if (bound && ts.isNamedImports(bound)) {
      for (const one of bound.elements) if (!one.isTypeOnly) found.push({ name: one.name, module, exported: (one.propertyName ?? one.name).text });
    }
    return found;
  });
}

export function planTopLevelSymbolRenames(params: {
  program: ts.Program;
  sources: readonly ts.SourceFile[];
  collisions: readonly TopLevelSymbolCollision[];
  cFunctionKeys?: ReadonlySet<string>;
}): TopLevelRenamePlan {
  const checker = params.program.getTypeChecker();
  const cFunctionKeys = params.cFunctionKeys ?? new Set<string>();
  const renames = new Map<string, string>();
  const renamedDeclarations = new Map<ts.Node, string>();
  const refused: TopLevelRenamePlan["refused"] = [];
  if (params.collisions.length === 0) return { renames, renamedDeclarations, refused };

  const stringReferenced = collectStringReferencedNames(params.sources, undefined, (method) => {
    const declarations = checker.getSymbolAtLocation(method)?.declarations ?? [];
    return declarations.length > 0 && declarations.every((one) => !one.getSourceFile().isDeclarationFile);
  });
  const byFile = new Map(params.sources.map((sourceFile) => [sourceFile.fileName, sourceFile]));
  const moduleTag = moduleTags(params.sources);
  /** símbolo declarado -> nome novo */
  const newNameBySymbol = new Map<ts.Symbol, string>();
  /** símbolo do binding de import (o alias, não o alvo) -> nome novo */
  const newNameByImportBinding = new Map<ts.Symbol, string>();

  for (const collision of params.collisions) {
    // The user-module import bindings of the name, renamed per module: the
    // prelude `const` takes the new name, and so does every reference of the
    // file that resolves to the binding itself.
    const plannedImports: Array<[ts.Symbol, ts.Node, string]> = [];
    let importBlocked: string | null = null;
    for (const fileName of collision.importFiles ?? []) {
      const sourceFile = byFile.get(fileName);
      if (!sourceFile) { importBlocked = "arquivo ausente no programa"; break; }
      for (const nameNode of importBindingsOf(sourceFile, collision.name, collision.native === true)) {
        const symbol = checker.getSymbolAtLocation(nameNode);
        if (!symbol) { importBlocked = "binding de import nao resolvido pelo checker"; break; }
        plannedImports.push([symbol, nameNode, `${collision.name}__${moduleTag(fileName)}`]);
      }
      if (importBlocked) break;
    }
    if (importBlocked) { refused.push({ collision, reason: importBlocked }); continue; }
    for (const [symbol, nameNode, newName] of plannedImports) {
      newNameByImportBinding.set(symbol, newName);
      renamedDeclarations.set(nameNode, newName);
    }
    if (collision.kind === "import") continue;
    if (ABI_RESERVED_NAME.test(collision.name)) {
      refused.push({ collision, reason: "prefixo reservado de ABI de plataforma ou do runtime" });
      continue;
    }
    if (stringReferenced.has(collision.name)) {
      refused.push({ collision, reason: "citado por string em symbolAddress/addressOf" });
      continue;
    }
    // Every homonymous declaration is renamed, imported or not: references
    // follow the checker symbol below, and the import alias preludes are
    // regenerated from `renamedDeclarations`, so no binding keeps the old name.
    const planned: Array<[ts.Symbol, ts.Node, string]> = [];
    let blocked: string | null = null;
    for (const fileName of collision.files) {
      const sourceFile = byFile.get(fileName);
      if (!sourceFile) { blocked = "arquivo ausente no programa"; break; }
      for (const declaration of declarationsOf(sourceFile, collision.name, cFunctionKeys)) {
        if (declaration.hasAbiExport) { blocked = "declaracao com export de ABI"; break; }
        const symbol = checker.getSymbolAtLocation(declaration.nameNode);
        if (!symbol) { blocked = "simbolo nao resolvido pelo checker"; break; }
        planned.push([symbol, declaration.nameNode, `${collision.name}__${moduleTag(fileName)}`]);
      }
      if (blocked) break;
    }
    if (blocked) { refused.push({ collision, reason: blocked }); continue; }
    for (const [symbol, nameNode, newName] of planned) {
      newNameBySymbol.set(symbol, newName);
      renamedDeclarations.set(nameNode, newName);
    }
  }
  if (newNameBySymbol.size === 0 && newNameByImportBinding.size === 0) return { renames, renamedDeclarations, refused };

  // Toda referência, em qualquer arquivo, que resolva para um símbolo planejado.
  for (const sourceFile of params.sources) {
    if (sourceFile.isDeclarationFile) continue;
    const visit = (node: ts.Node): void => {
      if (ts.isIdentifier(node)) {
        let symbol = referencedSymbol(checker, node);
        // A renamed import binding is matched before following the alias: its
        // target (another module's export, or a module) is shared by every importer.
        const importName = symbol ? newNameByImportBinding.get(symbol) : undefined;
        if (importName) {
          renames.set(`${sourceFile.fileName}:${node.getStart(sourceFile)}`, importName);
          ts.forEachChild(node, visit);
          return;
        }
        // `import { HDR } from './a'` cria um alias: seguir até a declaração.
        if (symbol && symbol.flags & ts.SymbolFlags.Alias) {
          try { symbol = checker.getAliasedSymbol(symbol); } catch { /* alias nao resolvivel */ }
        }
        const newName = symbol ? newNameBySymbol.get(symbol) : undefined;
        if (newName) renames.set(`${sourceFile.fileName}:${node.getStart(sourceFile)}`, newName);
      }
      ts.forEachChild(node, visit);
    };
    ts.forEachChild(sourceFile, visit);
  }
  return { renames, renamedDeclarations, refused };
}

function isExportedStatement(statement: ts.Statement): boolean {
  return ts.canHaveModifiers(statement) &&
    (ts.getModifiers(statement)?.some((modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword) ?? false);
}

/** Names a runtime source exports through `export { a as b }` (their binding keeps its name). */
function namedExportLocals(sourceFile: ts.SourceFile): Set<string> {
  const names = new Set<string>();
  for (const statement of sourceFile.statements) {
    if (ts.isExportDeclaration(statement) && !statement.moduleSpecifier && statement.exportClause && ts.isNamedExports(statement.exportClause)) {
      for (const element of statement.exportClause.elements) names.add((element.propertyName ?? element.name).text);
    }
    if (ts.isExportAssignment(statement) && ts.isIdentifier(statement.expression)) names.add(statement.expression.text);
  }
  return names;
}

function topLevelDeclarationNames(sourceFile: ts.SourceFile): Array<{ name: string; exported: boolean }> {
  const out: Array<{ name: string; exported: boolean }> = [];
  const exportedLocals = namedExportLocals(sourceFile);
  for (const statement of sourceFile.statements) {
    const exported = isExportedStatement(statement);
    if (isNamedDeclaration(statement) && statement.name) {
      out.push({ name: statement.name.text, exported: exported || exportedLocals.has(statement.name.text) });
      continue;
    }
    if (!ts.isVariableStatement(statement)) continue;
    for (const { text } of boundNames(statement)) out.push({ name: text, exported: exported || exportedLocals.has(text) });
  }
  return out;
}

/**
 * The runtime names the program must not declare at its top level: what a
 * `native:` import reaches (`once` of native:events, `parse` of native:time,
 * `setTimeout`...) and the bindings a runtime's own native imports put in the
 * prelude. They keep their names, so a program's homonym is renamed instead.
 */
export function collectRuntimeReservedNames(
  runtimeModules: ReadonlyArray<{ orderedSources: readonly ts.SourceFile[]; exportNames: ReadonlyMap<string, string> }>,
): Set<string> {
  const reserved = new Set<string>();
  for (const runtimeModule of runtimeModules) {
    for (const runtimeName of runtimeModule.exportNames.values()) reserved.add(runtimeName);
    for (const source of runtimeModule.orderedSources) for (const name of nativeImportNames(source)) reserved.add(name);
  }
  return reserved;
}

/** The names that the `native:` imports of a file bind: each one is a `const` of the top level, in the prelude of the file. */
function nativeImportNames(source: ts.SourceFile): string[] {
  return source.statements.flatMap((statement) => {
    if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier) || !statement.moduleSpecifier.text.startsWith("native:")) return [];
    const clause = statement.importClause, bindings = clause?.namedBindings;
    if (!clause || clause.isTypeOnly) return [];
    const named = !bindings ? [] : ts.isNamespaceImport(bindings) ? [bindings.name.text] : bindings.elements.flatMap((element) => element.isTypeOnly ? [] : [element.name.text]);
    return clause.name ? [clause.name.text, ...named] : named;
  });
}

/** The program's top-level declarations named like a reserved runtime name (renamed per module by planTopLevelSymbolRenames). */
export function collectRuntimeNameCollisions(
  userSources: readonly ts.SourceFile[],
  reserved: ReadonlySet<string>,
  alreadyPlanned: ReadonlySet<string>,
): TopLevelSymbolCollision[] {
  const byName = new Map<string, string[]>();
  for (const source of userSources) {
    if (source.isDeclarationFile) continue;
    for (const { name } of topLevelDeclarationNames(source)) {
      if (!reserved.has(name) || alreadyPlanned.has(name) || ABI_RESERVED_NAME.test(name)) continue;
      const files = byName.get(name) ?? [];
      if (!files.includes(source.fileName)) files.push(source.fileName);
      byName.set(name, files);
    }
  }
  return [...byName].map(([name, files]) => ({ name, kind: "variable" as const, files }));
}

/**
 * The program's `native:` import bindings that yield, renamed per module like a declaration:
 * - one named like ANOTHER export of the runtimes: `setTimeout` of `native:timers/promises` is a `const setTimeout`
 *   beside the function `setTimeout` of `native:timers`, woven with it;
 * - one whose name binds something else in another module: `import http from "native:http"` and
 *   `import * as http from "native:http"`, or `x` of `{ join as x }` and `{ basename as x }`.
 *
 * Only a binding that is a `const` of what a runtime exports can: one that is that very export is no binding at all, and
 * a feature reads the name of what it lowers itself. Two of those with one name are in `refused`.
 */
export function collectNativeBindingCollisions(
  userSources: readonly ts.SourceFile[],
  exportNamesByFeatureId: ReadonlyMap<string, ReadonlyMap<string, string>>,
): { collisions: TopLevelSymbolCollision[]; refused: TopLevelRenamePlan["refused"] } {
  const declared = new Set([...exportNamesByFeatureId.values()].flatMap((names) => [...names.values()]));
  const byName = new Map<string, Array<{ file: string; what: string; whole: boolean; yields: boolean }>>();
  for (const source of userSources) {
    if (source.isDeclarationFile) continue;
    for (const { name: { text }, module, exported } of nativeBindingsOf(source)) {
      const names = exportNamesByFeatureId.get(module), whole = exported === "*", target = names?.get(exported);
      const yields = whole ? names !== undefined && names.size > 0 : target !== undefined && target !== text;
      byName.set(text, [...byName.get(text) ?? [], { file: source.fileName, what: `${module}#${exported}`, whole: whole || exported === "default", yields }]);
    }
  }
  const collisions: TopLevelSymbolCollision[] = [], refused: TopLevelRenamePlan["refused"] = [];
  for (const [name, bindings] of byName) {
    const collision = (files: string[]): TopLevelSymbolCollision => ({ name, kind: "import", files, importFiles: files, native: true });
    const differ = new Set(bindings.map((one) => one.what)).size > 1;
    const yielding = bindings.filter((one) => one.yields && (differ || (!one.whole && declared.has(name))));
    if (yielding.length > 0) collisions.push(collision(yielding.map((one) => one.file)));
    const kept = bindings.filter((one) => !yielding.includes(one));
    if (new Set(kept.map((one) => one.what)).size > 1) {
      refused.push({ collision: collision(kept.map((one) => one.file)), reason: "o mesmo nome liga imports nativos diferentes em modulos diferentes" });
    }
  }
  return { collisions, refused };
}

/**
 * Feature runtimes share the program's flat top-level scope: an internal helper
 * of a runtime (`const c = foreign.lib("c")` in the timers kernel) and a user's
 * `const c` were one binding. A runtime's top-level names that collide with a
 * user name (one that a `native:` import binds is one) or with another runtime's are renamed inside the runtimes. That
 * includes names one runtime file exports to another (the HTTP/2 core's
 * `Frame`, the TLS core's `Bytes`): only the names a `native:` import reaches
 * (`publicNames`), names with an ABI prefix, ABI exports and names reached by
 * string keep theirs. A declaration is renamed once, by file and name, so a
 * file shared by two runtimes (woven once, KNOWN_ISSUES §209) and every file
 * importing it agree; references are resolved by each runtime's own checker,
 * through import aliases. The renamed declarations (and the import specifiers
 * that bind them) come back for the runtime's import alias preludes.
 */
export function planRuntimeTopLevelRenames(params: {
  userSources: readonly ts.SourceFile[];
  runtimeModules: ReadonlyArray<{
    orderedSources: readonly ts.SourceFile[];
    checker: ts.TypeChecker;
    /** Every source of the runtime's program, including the copies of files another runtime weaves. */
    allSources?: readonly ts.SourceFile[];
  }>;
  publicNames?: ReadonlySet<string>;
  cFunctionKeys?: ReadonlySet<string>;
}): { renames: Map<string, string>; renamedDeclarations: Map<ts.Node, string> } {
  const renames = new Map<string, string>();
  const renamedDeclarations = new Map<ts.Node, string>();
  const cFunctionKeys = params.cFunctionKeys ?? new Set<string>();
  const publicNames = params.publicNames ?? new Set<string>();
  const declaredBy = new Map<string, Set<string>>();
  const note = (name: string, fileName: string): void => {
    const files = declaredBy.get(name) ?? new Set<string>();
    files.add(fileName);
    declaredBy.set(name, files);
  };
  for (const source of params.userSources) {
    if (source.isDeclarationFile) continue;
    for (const { name } of topLevelDeclarationNames(source)) note(name, source.fileName);
    for (const name of nativeImportNames(source)) note(name, source.fileName);
  }
  const runtimeSources: ts.SourceFile[] = [];
  const seenRuntimeFiles = new Set<string>();
  for (const runtimeModule of params.runtimeModules) {
    for (const source of runtimeModule.orderedSources) {
      if (source.isDeclarationFile || seenRuntimeFiles.has(source.fileName)) continue;
      seenRuntimeFiles.add(source.fileName);
      runtimeSources.push(source);
      for (const { name } of topLevelDeclarationNames(source)) note(name, source.fileName);
    }
  }
  // `addressOf(subtractRaw)` keeps the name of THAT function; a `subtractRaw` of another file still gets its own.
  const held = new Set<string>();
  const checkerOf = new Map(params.runtimeModules.flatMap((one) => one.orderedSources.map((source) => [source, one.checker] as const)));
  const stringReferenced = collectStringReferencedNames(runtimeSources, (node) => {
    const checker = checkerOf.get(node.getSourceFile());
    for (const declaration of (checker && targetSymbol(checker, node))?.declarations ?? []) held.add(`${declaration.getSourceFile().fileName}\0${node.text}`);
    return undefined;
  });
  /** `${fileName}\0${name}` of a renamed runtime declaration -> its new name */
  const newNameByDeclaration = new Map<string, string>();
  const moduleTag = moduleTags(runtimeSources);
  for (const source of runtimeSources) {
    for (const { name, exported } of topLevelDeclarationNames(source)) {
      if (ABI_RESERVED_NAME.test(name) || stringReferenced.has(name) || held.has(`${source.fileName}\0${name}`)) continue;
      // A name a `native:` import reaches keeps it (the program's homonym yields, collectRuntimeNameCollisions).
      if (exported && publicNames.has(name)) continue;
      if ((declaredBy.get(name)?.size ?? 0) < 2) continue;
      const declarations = declarationsOf(source, name, cFunctionKeys);
      if (declarations.length === 0 || declarations.some((declaration) => declaration.hasAbiExport)) continue;
      newNameByDeclaration.set(`${source.fileName}\0${name}`, `${name}__rt_${moduleTag(source.fileName)}`);
    }
  }
  if (newNameByDeclaration.size === 0) return { renames, renamedDeclarations };
  /**
   * The new name of the top-level runtime declaration `symbol` stands for, if
   * renamed. A same-name import binding is that declaration; an aliased one
   * (`import { X as Y }`) is its own binding, `const Y = X` in the prelude.
   */
  const newNameOf = (checker: ts.TypeChecker, symbol: ts.Symbol | undefined): string | undefined => {
    if (!symbol) return undefined;
    let target = symbol;
    if ((symbol.flags & ts.SymbolFlags.Alias) !== 0) {
      target = checker.getAliasedSymbol(symbol);
      if (target.name !== symbol.name) return undefined;
    }
    for (const declaration of target.declarations ?? []) {
      const statement = ts.isVariableDeclaration(declaration) ? declaration.parent?.parent : declaration;
      if (!statement || !ts.isSourceFile(statement.parent)) continue;
      const name = (declaration as ts.NamedDeclaration).name;
      if (!name || !ts.isIdentifier(name)) continue;
      const newName = newNameByDeclaration.get(`${statement.parent.fileName}\0${name.text}`);
      if (newName) return newName;
    }
    return undefined;
  };
  const renamedFiles = new Set<string>();
  for (const runtimeModule of params.runtimeModules) {
    const checker = runtimeModule.checker;
    for (const source of runtimeModule.orderedSources) {
      if (source.isDeclarationFile || renamedFiles.has(source.fileName)) continue;
      renamedFiles.add(source.fileName);
      const visit = (node: ts.Node): void => {
        // `ns.X`, `{ X: v }` and `export { X as Y }` name a member or an export, not the binding.
        const parent = node.parent;
        const memberName =
          (ts.isPropertyAccessExpression(parent) && parent.name === node) ||
          (ts.isQualifiedName(parent) && parent.right === node) ||
          (ts.isPropertyAssignment(parent) && parent.name === node) ||
          (ts.isExportSpecifier(parent) && parent.name === node && parent.propertyName !== undefined);
        if (ts.isIdentifier(node) && !memberName) {
          const newName = newNameOf(checker, referencedSymbol(checker, node));
          if (newName) {
            renames.set(`${source.fileName}:${node.getStart(source)}`, newName);
            const declares =
              (ts.isImportSpecifier(parent) && parent.name === node) ||
              ((isNamedDeclaration(parent) || ts.isVariableDeclaration(parent)) && parent.name === node);
            if (declares) renamedDeclarations.set(node, newName);
          }
        }
        ts.forEachChild(node, visit);
      };
      ts.forEachChild(source, visit);
    }
  }
  // A runtime's own copy of a file another runtime weaves is not lowered, but
  // its export map (for the preludes) names the declarations: same rename.
  for (const runtimeModule of params.runtimeModules) {
    for (const source of runtimeModule.allSources ?? []) {
      if (source.isDeclarationFile || runtimeModule.orderedSources.includes(source)) continue;
      for (const { name } of topLevelDeclarationNames(source)) {
        const newName = newNameByDeclaration.get(`${source.fileName}\0${name}`);
        if (!newName) continue;
        for (const declaration of declarationsOf(source, name, cFunctionKeys)) renamedDeclarations.set(declaration.nameNode, newName);
      }
    }
  }
  return { renames, renamedDeclarations };
}
