/**
 * Native link requirement discovery.
 *
 * Um módulo declara o que precisa do linker NO PRÓPRIO `.ts`, ao lado do código
 * que precisa:
 *
 *   import { framework } from "native:link";
 *   framework("Security");
 *
 * O compilador coleta essas declarações e as devolve em
 * `CompileToAssemblyResult.linkRequirements`; quem linka (cli.ts, ou o build do
 * projeto) concatena. Não existe efeito em tempo de execução — a chamada é
 * removida do programa pelo `transformStatements` da feature.
 *
 * POR QUE ISTO EXISTE: sem ele, um módulo que precisa de `-framework Security`
 * tem que passar `--no-link` e refazer à mão a invocação do clang que o CLI já
 * sabe montar, só para acrescentar um argumento. O requisito acaba morando num
 * arquivo de build copiado, longe do código que o criou.
 *
 * A seleção por plataforma NÃO é responsabilidade desta API: um
 * `vault.macos.ts` só é compilado em `--platform=darwin`, então a declaração
 * que ele faz já é naturalmente específica daquele alvo.
 */
import ts from "typescript";
import { type AppNeeds, NeedsError, needsOf } from "./needs.ts";

/** Nomes exportados por `native:link`, e o que cada um adiciona ao link. */
const LINK_DECLARATORS = ["framework", "library", "linkFlag", "whenExtended"] as const;
export type LinkDeclarator = (typeof LINK_DECLARATORS)[number];

export interface NativeLinkBindings {
  hasNativeLink: boolean;
  /** nome local -> qual declarador ele é (cobre `import { framework as fw }`) */
  declaratorByLocalName: Map<string, LinkDeclarator>;
  /** `-framework <nome>`; só faz sentido em alvos Apple. */
  frameworks: string[];
  /** `-l<nome>` */
  libraries: string[];
  /** repassado ao linker literalmente (ex.: `-Wl,-init,_main`) */
  flags: string[];
  /** As chamadas de `whenExtended`; o que elas pedem só se sabe com o programa inteiro. */
  whenExtended: ts.CallExpression[];
  needs: AppNeeds;
  errors: string[];
}

export function createEmptyNativeLinkBindings(): NativeLinkBindings {
  return {
    hasNativeLink: false,
    declaratorByLocalName: new Map<string, LinkDeclarator>(),
    frameworks: [],
    libraries: [],
    flags: [],
    whenExtended: [],
    needs: {},
    errors: [],
  };
}

function isLinkDeclarator(name: string): name is LinkDeclarator {
  return (LINK_DECLARATORS as readonly string[]).includes(name);
}

function formatError(node: ts.Node, message: string): string {
  const source = node.getSourceFile();
  const { line, character } = source.getLineAndCharacterOfPosition(
    node.getStart(source),
  );
  return `[native:link] ${message} at ${source.fileName}:${line + 1}:${character + 1}`;
}

/** Acrescenta preservando a ordem de declaração e sem repetir. */
function pushUnique(target: string[], value: string): void {
  if (!target.includes(value)) target.push(value);
}

function collectImports(
  bindings: NativeLinkBindings,
  sourceFile: ts.SourceFile,
): void {
  ts.forEachChild(sourceFile, (node) => {
    if (!ts.isImportDeclaration(node)) return;
    if (!ts.isStringLiteral(node.moduleSpecifier)) return;
    if (node.moduleSpecifier.text !== "native:link") return;
    bindings.hasNativeLink = true;
    const named = node.importClause?.namedBindings;
    if (!named || !ts.isNamedImports(named)) return;
    for (const entry of named.elements) {
      const imported = entry.propertyName?.text ?? entry.name.text;
      if (!isLinkDeclarator(imported)) {
        bindings.errors.push(
          formatError(
            entry,
            `\`native:link\` não exporta \`${imported}\` (esperado: ${LINK_DECLARATORS.join(", ")})`,
          ),
        );
        continue;
      }
      bindings.declaratorByLocalName.set(entry.name.text, imported);
    }
  });
}

function recordCall(
  bindings: NativeLinkBindings,
  declarator: LinkDeclarator,
  call: ts.CallExpression,
): void {
  if (declarator === "whenExtended") {
    bindings.whenExtended.push(call);
    return;
  }
  if (call.arguments.length !== 1) {
    bindings.errors.push(
      formatError(call, `\`${declarator}(nome)\` exige exatamente um argumento`),
    );
    return;
  }
  const argument = call.arguments[0]!;
  // Literal obrigatório: o requisito precisa ser conhecido em tempo de
  // compilação, porque ele sai no resultado da compilação, não em runtime.
  if (!ts.isStringLiteral(argument) && !ts.isNoSubstitutionTemplateLiteral(argument)) {
    bindings.errors.push(
      formatError(argument, `\`${declarator}(nome)\` exige string literal`),
    );
    return;
  }
  const value = argument.text;
  if (value.length === 0) {
    bindings.errors.push(formatError(argument, `\`${declarator}("")\` está vazio`));
    return;
  }
  if (declarator === "framework") pushUnique(bindings.frameworks, value);
  else if (declarator === "library") pushUnique(bindings.libraries, value);
  else pushUnique(bindings.flags, value);
}

function collectCalls(
  bindings: NativeLinkBindings,
  sourceFile: ts.SourceFile,
): void {
  const visit = (node: ts.Node): void => {
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression)) {
      const declarator = bindings.declaratorByLocalName.get(node.expression.text);
      if (declarator) recordCall(bindings, declarator, node);
    }
    ts.forEachChild(node, visit);
  };
  ts.forEachChild(sourceFile, visit);
}

export function collectNativeLinkBindings(
  sourceFile: ts.SourceFile,
): NativeLinkBindings {
  const bindings = createEmptyNativeLinkBindings();
  collectImports(bindings, sourceFile);
  if (bindings.declaratorByLocalName.size > 0) collectCalls(bindings, sourceFile);
  return bindings;
}

export function collectGlobalNativeLinkBindings(
  program: ts.Program,
): NativeLinkBindings {
  const accumulated = createEmptyNativeLinkBindings();
  for (const sourceFile of program.getSourceFiles()) {
    if (sourceFile.isDeclarationFile) continue;
    const fileBindings = collectNativeLinkBindings(sourceFile);
    if (!fileBindings.hasNativeLink) continue;
    accumulated.hasNativeLink = true;
    for (const [local, declarator] of fileBindings.declaratorByLocalName) {
      accumulated.declaratorByLocalName.set(local, declarator);
    }
    for (const value of fileBindings.frameworks) pushUnique(accumulated.frameworks, value);
    for (const value of fileBindings.libraries) pushUnique(accumulated.libraries, value);
    for (const value of fileBindings.flags) pushUnique(accumulated.flags, value);
    accumulated.whenExtended.push(...fileBindings.whenExtended);
    accumulated.errors.push(...fileBindings.errors);
  }
  try {
    accumulated.needs = needsOf(program, accumulated.whenExtended);
  } catch (error) {
    if (!(error instanceof NeedsError)) throw error;
    accumulated.errors.push(formatError(error.node, error.message));
  }
  return accumulated;
}

/**
 * Achata o requisito em argumentos de linker, na ordem canônica
 * (frameworks, bibliotecas, flags cruas). É o que o driver de link concatena.
 */
export function nativeLinkArguments(bindings: NativeLinkBindings): string[] {
  const args: string[] = [];
  for (const name of bindings.frameworks) args.push("-framework", name);
  for (const name of bindings.libraries) args.push(`-l${name}`);
  args.push(...bindings.flags);
  return args;
}
