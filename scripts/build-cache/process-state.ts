/**
 * Estado de módulo MUTADO no código que roda dentro de uma compilação
 * (compilador, assembler, features e providers carregados por ele).
 *
 * Num processo que compila várias vezes (worker quente, hot reload), esse
 * estado passa de uma compilação para a seguinte. Cada achado precisa ser
 * seguro (redefinido antes de todo uso, ou indexado por nó do TypeScript) ou
 * zerado no início de cada compilação. A guarda está em `build-cache.test.ts`.
 *
 * Análise sintática (AST): variável de topo de módulo `let` reatribuída,
 * coleção de topo alterada (`.set/.add/.push/...`), propriedade de objeto de
 * topo escrita, ou objeto de topo criado por `new`/fábrica com método chamado
 * dentro de função (suspeito: pode guardar estado). Código de runtime (TS
 * compilado PARA o alvo, não executado pelo Bun) fica de fora.
 */
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, normalize } from "node:path";
import type * as TS from "typescript";

export interface ModuleStateFinding {
  /** `<arquivo relativo à raiz>#<nome>` */
  id: string;
  line: number;
  how: string;
}

const MUTATORS = new Set(["set", "add", "push", "delete", "clear", "splice", "unshift", "pop", "shift", "sort", "reverse", "fill"]);
const SAFE_CONSTRUCTORS = /^(Map|Set|WeakMap|WeakSet|Array|RegExp|TextEncoder|TextDecoder|Error)$/;
const RUNTIME_SOURCE = /\/(?:runtime|testing)\/|\/runtime[-.a-z0-9]*\.ts$|\.test\.tsx?$|\.d\.ts$/;

/**
 * O que roda dentro de uma compilação: o compilador com o seu `cli.ts`, assembler e, de
 * cada pacote com `nativeCompiler` no package.json, o diretório da `entry`
 * (feature) ou do `virtualModuleProvider`. Os `runtimeEntries` (TS compilado
 * para o alvo) ficam de fora. Descoberta genérica: nenhum nome de pacote aqui.
 */
export function compilerProcessSources(root: string): { dirs: string[]; runtimeFiles: Set<string> } {
  const dirs = ["packages/ts-native-compiler/src", "packages/ts-native-asm/src"];
  const runtimeFiles = new Set<string>();
  for (const name of readdirSync(join(root, "packages"))) {
    const manifest = join(root, "packages", name, "package.json");
    if (!existsSync(manifest)) continue;
    const native = (JSON.parse(readFileSync(manifest, "utf8")) as { nativeCompiler?: Record<string, unknown> }).nativeCompiler;
    if (!native) continue;
    for (const key of ["entry", "virtualModuleProvider"]) {
      const value = native[key];
      if (typeof value === "string") dirs.push(normalize(join("packages", name, dirname(value))));
    }
    const runtime = native.runtimeEntries;
    if (Array.isArray(runtime)) for (const file of runtime) runtimeFiles.add(normalize(join("packages", name, String(file))));
  }
  return { dirs: [...new Set(dirs)], runtimeFiles };
}

export function findModuleState(root: string, dirs: string[], runtimeFiles = new Set<string>()): ModuleStateFinding[] {
  const ts = createRequire(join(root, "package.json"))("typescript") as typeof TS;
  const listed = spawnSync("git", ["ls-files", "-co", "--exclude-standard", "-z", ...dirs], {
    cwd: root,
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  });
  const files = `${listed.stdout ?? ""}`
    .split("\0")
    .filter((file) => /\.tsx?$/.test(file) && !RUNTIME_SOURCE.test(file) && !runtimeFiles.has(file));
  const findings: ModuleStateFinding[] = [];
  for (const file of files) {
    const sf = ts.createSourceFile(file, readFileSync(join(root, file), "utf8"), ts.ScriptTarget.Latest, true);
    const lineOf = (node: TS.Node): number => sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;
    const top = new Map<string, number>();
    const constructed = new Set<string>();
    for (const statement of sf.statements) {
      if (ts.isVariableStatement(statement)) {
        for (const declaration of statement.declarationList.declarations) {
          if (!ts.isIdentifier(declaration.name)) continue;
          top.set(declaration.name.text, lineOf(declaration));
          const init = declaration.initializer;
          if (init && ts.isNewExpression(init) && !SAFE_CONSTRUCTORS.test(init.expression.getText(sf))) constructed.add(declaration.name.text);
          if (init && ts.isCallExpression(init)) constructed.add(declaration.name.text);
        }
      }
      if (ts.isClassDeclaration(statement) && statement.name) {
        for (const member of statement.members) {
          const modifiers = ts.canHaveModifiers(member) ? ts.getModifiers(member) : undefined;
          const isStatic = modifiers?.some((m) => m.kind === ts.SyntaxKind.StaticKeyword);
          const isReadonly = modifiers?.some((m) => m.kind === ts.SyntaxKind.ReadonlyKeyword);
          if (ts.isPropertyDeclaration(member) && isStatic && !isReadonly && ts.isIdentifier(member.name)) {
            top.set(`${statement.name.text}.${member.name.text}`, lineOf(member));
          }
        }
      }
    }
    const found = new Map<string, string>();
    const insideFunction = (node: TS.Node): boolean => {
      for (let parent = node.parent; parent; parent = parent.parent) if (ts.isFunctionLike(parent)) return true;
      return false;
    };
    const visit = (node: TS.Node): void => {
      if (insideFunction(node)) {
        if (
          ts.isBinaryExpression(node) &&
          node.operatorToken.kind >= ts.SyntaxKind.FirstAssignment &&
          node.operatorToken.kind <= ts.SyntaxKind.LastAssignment
        ) {
          let target: TS.Expression = node.left;
          const direct = ts.isIdentifier(target);
          while (ts.isPropertyAccessExpression(target) || ts.isElementAccessExpression(target)) target = target.expression;
          if (ts.isIdentifier(target) && top.has(target.text)) found.set(target.text, direct ? "reatribuída" : "propriedade escrita");
          if (ts.isPropertyAccessExpression(node.left) && ts.isIdentifier(node.left.expression)) {
            const staticName = `${node.left.expression.text}.${node.left.name.text}`;
            if (top.has(staticName)) found.set(staticName, "estático escrito");
          }
        }
        if ((ts.isPrefixUnaryExpression(node) || ts.isPostfixUnaryExpression(node)) && (node.operator === ts.SyntaxKind.PlusPlusToken || node.operator === ts.SyntaxKind.MinusMinusToken) && ts.isIdentifier(node.operand) && top.has(node.operand.text)) {
          found.set(node.operand.text, "++/--");
        }
        if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) && ts.isIdentifier(node.expression.expression)) {
          const name = node.expression.expression.text;
          if (top.has(name) && MUTATORS.has(node.expression.name.text)) found.set(name, `.${node.expression.name.text}()`);
          else if (constructed.has(name) && !found.has(name)) found.set(name, `objeto de módulo, chama .${node.expression.name.text}()`);
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(sf);
    for (const [name, how] of found) findings.push({ id: `${file}#${name}`, line: top.get(name)!, how });
  }
  return findings.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}
