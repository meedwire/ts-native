import { existsSync, readdirSync, readFileSync } from "fs";
import { dirname, relative, resolve } from "path";
import ts from "typescript";

interface Violation {
  file: string;
  rule: string;
  detail: string;
}

const ROOT = resolve(import.meta.dir, "..");
const COMPILER_SRC = resolve(ROOT, "packages/ts-native-compiler/src");
const LLVM_DIR = resolve(COMPILER_SRC, "llvm");
const EMITTER_DIR = resolve(LLVM_DIR, "emitter");
const FEATURES_DIR = resolve(COMPILER_SRC, "features");
const NATIVE_ASM_SRC = resolve(ROOT, "packages/ts-native-asm/src");

function toPosix(path: string): string {
  return path.replaceAll("\\", "/");
}

function isTsFile(path: string): boolean {
  return path.endsWith(".ts");
}

function listFiles(dir: string): string[] {
  if (!existsSync(dir)) return [];
  const out: string[] = [];
  const stack = [dir];
  while (stack.length > 0) {
    const current = stack.pop()!;
    for (const entry of readdirSync(current, { withFileTypes: true })) {
      const full = resolve(current, entry.name);
      if (entry.isDirectory()) {
        stack.push(full);
        continue;
      }
      if (entry.isFile() && isTsFile(full)) {
        out.push(full);
      }
    }
  }
  return out.sort();
}

function extractImports(content: string): string[] {
  const imports = new Set<string>();
  const fromRe = /\b(?:import|export)\s+[\s\S]*?\sfrom\s+["']([^"']+)["']/g;
  const sideEffectRe = /\bimport\s+["']([^"']+)["']/g;
  let m: RegExpExecArray | null;
  while ((m = fromRe.exec(content))) {
    imports.add(m[1]!);
  }
  while ((m = sideEffectRe.exec(content))) {
    imports.add(m[1]!);
  }
  return [...imports];
}

function resolveImport(fromFile: string, spec: string): string | null {
  if (spec.startsWith(".")) {
    return resolve(dirname(fromFile), spec);
  }
  if (spec.startsWith("/")) {
    return spec;
  }
  return null;
}

function inside(path: string, base: string): boolean {
  const rel = relative(base, path);
  return rel !== "" && !rel.startsWith("..") && !rel.startsWith("/");
}

function check(): Violation[] {
  const violations: Violation[] = [];
  const files = [...listFiles(COMPILER_SRC), ...listFiles(NATIVE_ASM_SRC)];

  for (const file of files) {
    const content = readFileSync(file, "utf8");
    const imports = extractImports(content);

    for (const spec of imports) {
      const resolvedImport = resolveImport(file, spec);
      const specPosix = toPosix(spec);
      const resolvedPosix = resolvedImport ? toPosix(resolvedImport) : "";

      const fileInCompiler = inside(file, COMPILER_SRC);
      const fileInLLVM = inside(file, LLVM_DIR) || file === resolve(LLVM_DIR, "emit.ts");
      const fileInEmitter = inside(file, EMITTER_DIR);
      const fileInFeatures = inside(file, FEATURES_DIR);
      const fileInNativeAsm = inside(file, NATIVE_ASM_SRC);

      if (fileInEmitter) {
        if (
          specPosix.includes("/parser/") ||
          resolvedPosix.includes("/packages/ts-native-compiler/src/parser/")
        ) {
          violations.push({
            file,
            rule: "emitter-no-parser-import",
            detail: `Emitter não pode importar parser/lowering (${spec})`,
          });
        }
      }

      if (fileInCompiler && !fileInLLVM) {
        if (
          specPosix.includes("/llvm/emitter/") ||
          resolvedPosix.includes("/packages/ts-native-compiler/src/llvm/emitter/")
        ) {
          violations.push({
            file,
            rule: "public-llvm-entrypoint-only",
            detail: `Import interno de emitter fora de llvm/* (${spec}); use ./llvm/emit.ts`,
          });
        }
      }

      if (!fileInNativeAsm) {
        if (
          specPosix.includes("@meedwire/ts-native-asm/src/arch/") ||
          resolvedPosix.includes("/packages/ts-native-asm/src/arch/")
        ) {
          violations.push({
            file,
            rule: "native-asm-arch-internal-forbidden",
            detail: `Import de internals de arquitetura é proibido (${spec}); use ts-native-asm/src/index.ts`,
          });
        }
      }

      // A feature is its folder: from outside, only its index.ts and the vocabularies it publishes.
      if (fileInCompiler && !fileInFeatures && /\/packages\/ts-native-compiler\/src\/features\/[^/]+\/(bindings|[a-z-]+-pass|runtime\/.+)(\.ts)?$/.test(resolvedPosix)) {
        violations.push({
          file,
          rule: "feature-internals-private",
          detail: `Fora de features/ não se importa o interior de uma feature (${spec}); use o index.ts dela ou o registry`,
        });
      }

      if (file === resolve(COMPILER_SRC, "index.ts")) {
        if (
          specPosix.includes("/llvm/emitter/") ||
          specPosix.endsWith("./llvm/emitter/program.ts") ||
          resolvedPosix.includes("/packages/ts-native-compiler/src/llvm/emitter/")
        ) {
          violations.push({
            file,
            rule: "compiler-index-public-api-only",
            detail: `packages/ts-native-compiler/src/index.ts deve usar ./llvm/emit.ts, não internals (${spec})`,
          });
        }
      }

      if (
        file.endsWith("/features/contracts.ts") &&
        specPosix.includes("buildRuntimeSource")
      ) {
        violations.push({
          file,
          rule: "feature-contract-no-build-runtime-source",
          detail: "contracts.ts não deve reintroduzir buildRuntimeSource no contrato canônico",
        });
      }
    }
  }

  checkTsNativeIsUiFree(files, violations);
  checkPackageBoundaries(violations);

  return violations;
}

// ---------------------------------------------------------------------------
// ts-native NAO PODE SABER QUE ts-native-ui EXISTE.
//
// A regra vem do produto, nao do gosto: quem usa o ts-native como compilador tem
// que poder usa-lo sem nunca ouvir falar do ts-native-ui. Toda mencao a `ntui`
// dentro de packages/ts-native-compiler ou packages/ts-native-asm e um vazamento de um
// projeto no outro.
//
// A divida existente esta ENUMERADA abaixo com o numero de mencoes de cada
// arquivo. O numero so pode CAIR: mexer num desses arquivos e deixar mais
// acoplamento falha o check, e zerar um arquivo exige tira-lo da lista. Assim a
// regra passa a valer para todo codigo novo mesmo antes de a divida acabar.
//
// Comentario nao conta — o que acopla e o codigo.
// ---------------------------------------------------------------------------
// DIVIDA ZERADA. Os geradores de app/host do ts-native-ui sairam do compilador e
// viraram um provider de modulos virtuais do proprio ts-native-ui
// (`packages/ts-native-ui-app`), ligado por descoberta
// generica em `packages/ts-native-compiler/src/pipeline/virtual-modules.ts`. O compilador
// so conhece `{ virtualPath, source, excludeFromJniMetadata?,
// providesSyntheticJniHost? }`; nenhum nome de framework de UI sobrou aqui.
//
// Esta lista deve permanecer VAZIA. Qualquer entrada nova e um retrocesso.
const TS_NATIVE_UI_DEBT: Record<string, number> = {};

function countUiMentions(content: string): number {
  let total = 0;
  for (const rawLine of content.split("\n")) {
    const line = rawLine.trim();
    // Comentario nao acopla nada.
    if (line.startsWith("//") || line.startsWith("*") || line.startsWith("/*")) continue;
    const matches = rawLine.match(/ntui|ts-native-ui|ts_native_ui/g);
    if (matches) total += matches.length;
  }
  return total;
}

function checkTsNativeIsUiFree(files: string[], out: Violation[]): void {
  for (const file of files) {
    const relative = toPosix(file).split("/native-ts-compiler/")[1] ?? toPosix(file);
    const mentions = countUiMentions(readFileSync(file, "utf8"));
    if (mentions === 0) continue;
    const allowed = TS_NATIVE_UI_DEBT[relative];
    if (allowed === undefined) {
      out.push({
        file,
        rule: "ts-native-must-not-know-ts-native-ui",
        detail:
          `${mentions} mencao(oes) a ts-native-ui em codigo de ts-native. ` +
          "Quem usa o compilador tem que poder usa-lo sem saber que o ts-native-ui existe.",
      });
      continue;
    }
    if (mentions > allowed) {
      out.push({
        file,
        rule: "ts-native-ui-debt-grew",
        detail:
          `acoplamento com ts-native-ui AUMENTOU: ${mentions} mencoes contra ${allowed} registradas. ` +
          "A divida so pode cair; atualize TS_NATIVE_UI_DEBT em scripts/check-architecture.ts ao reduzi-la.",
      });
    }
  }
}

// ---------------------------------------------------------------------------
// UM PACOTE SO CONHECE O QUE DECLARA.
//
// Cada pasta de `packages/` e instalada sozinha: um caminho relativo que sai dela, ou um nome fora do package.json, funciona aqui e quebra na
// maquina de quem instala. E as dependencias so descem: um ciclo quer dizer que os dois sao um pacote so.
// Um teste nao vai no pacote: pode usar `scripts/` e `examples/`, e olhar para cima se declarar em devDependencies.
// ---------------------------------------------------------------------------
interface Package {
  name: string;
  folder: string;
  dependencies: string[];
  devDependencies: string[];
}

function readPackages(): Package[] {
  return readdirSync(resolve(ROOT, "packages"), { withFileTypes: true }).filter((entry) => entry.isDirectory()).flatMap((entry) => {
    const folder = resolve(ROOT, "packages", entry.name), manifest = resolve(folder, "package.json");
    if (!existsSync(manifest)) return [];
    const read: { name: string; dependencies?: Record<string, string>; devDependencies?: Record<string, string> } = JSON.parse(readFileSync(manifest, "utf8"));
    return [{ name: read.name, folder, dependencies: Object.keys(read.dependencies ?? {}), devDependencies: Object.keys(read.devDependencies ?? {}) }];
  });
}

function checkPackageBoundaries(out: Violation[]): void {
  const packages = readPackages(), names = new Set(packages.map((one) => one.name));
  for (const { name, folder, dependencies, devDependencies } of packages) {
    for (const path of new Bun.Glob("{src,tools}/**/*.{ts,tsx}").scanSync(folder)) {
      const file = resolve(folder, path), test = /\.test\.tsx?$/.test(path) || path.startsWith("tools/");
      for (const { fileName: spec } of ts.preProcessFile(readFileSync(file, "utf8")).importedFiles) {
        if (spec.startsWith(".")) {
          const target = resolve(dirname(file), spec);
          if (!inside(target, folder) && !(test && !inside(target, resolve(ROOT, "packages")))) out.push({ file, rule: "package-relative-import", detail: `${spec} sai do pacote; importe pelo nome` });
          continue;
        }
        const owner = spec.split("/")[0] ?? "";
        if (!names.has(owner) || owner === name || dependencies.includes(owner) || (test && devDependencies.includes(owner))) continue;
        out.push({ file, rule: "package-undeclared-import", detail: `${owner} nao esta nas ${test ? "devDependencies" : "dependencies"} de ${name}` });
      }
    }
  }
  const byName = new Map(packages.map((one) => [one.name, one])), done = new Set<string>();
  const walk = (name: string, above: string[]): void => {
    const one = byName.get(name);
    if (one === undefined || done.has(name)) return;
    if (above.includes(name)) {
      out.push({ file: resolve(one.folder, "package.json"), rule: "package-cycle", detail: [...above.slice(above.indexOf(name)), name].join(" -> ") });
      return;
    }
    for (const next of one.dependencies) walk(next, [...above, name]);
    done.add(name);
  };
  for (const { name } of packages) walk(name, []);
}

function main(): void {
  const violations = check();
  if (violations.length === 0) {
    console.log("[check-architecture] OK: nenhuma violação de fronteira encontrada");
    return;
  }

  console.error(`[check-architecture] ${violations.length} violação(ões) encontrada(s):`);
  for (const v of violations) {
    console.error(
      `- ${toPosix(relative(ROOT, v.file))} :: ${v.rule} :: ${v.detail}`,
    );
  }
  process.exit(1);
}

main();
