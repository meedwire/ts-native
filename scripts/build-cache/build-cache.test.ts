import { afterAll, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { scratchRoot } from "../../packages/ts-native-compiler/src/pipeline/cache-root.ts";
import { createCheckCompilerCache } from "../check-compiler-cache.ts";
import { CompilePool } from "./compile-pool.ts";
import { DepStates, depsFromTrace, readBuildTrace, readBuildTraceTree } from "../../packages/ts-native-compiler/src/reuse/deps.ts";
import { compilerProcessSources, findModuleState } from "./process-state.ts";
import { openBuildCacheStore, removeStoreFiles } from "./store.ts";

const PRELOAD = join(import.meta.dir, "../../packages/ts-native-compiler/src/reuse/trace-preload.ts");
const root = mkdtempSync(join(tmpdir(), "ntsc-build-cache-test-"));
afterAll(() => rmSync(root, { recursive: true, force: true }));

function write(rel: string, text: string): string {
  const path = join(root, rel);
  mkdirSync(join(path, ".."), { recursive: true });
  writeFileSync(path, text);
  return path;
}

/** Roda `entry` rastreado e devolve as dependências, relativas a `root`. */
function trace(entry: string) {
  const out = join(root, "out", "trace.json");
  mkdirSync(join(root, "out"), { recursive: true });
  const proc = spawnSync("bun", [`--preload=${PRELOAD}`, entry], {
    cwd: root,
    env: { ...process.env, NTSC_BUILD_TRACE_OUT: out },
    encoding: "utf8",
  });
  expect(proc.stderr).toBe("");
  expect(proc.status).toBe(0);
  const file = readBuildTrace(out);
  expect(file).not.toBeNull();
  return depsFromTrace(file!, root, [join(root, "out")]);
}

test("rastreio: pega import nomeado, default, namespace, require, sondagem, listagem e argumento de processo filho", () => {
  write("data/named.txt", "a");
  write("data/default.txt", "b");
  write("data/namespace.txt", "c");
  write("data/required.txt", "d");
  write("data/clang-input.S", "e");
  write("out/previous.s", "saída de compilação anterior");
  write("lib/helper.ts", `export const helper = 1;\n`);
  write("dir/x.txt", "x");
  const entry = write(
    "main.ts",
    `import { readFileSync, existsSync, readdirSync } from "fs";
import fsDefault from "node:fs";
import * as fsNamespace from "fs";
import { spawnSync } from "node:child_process";
import { helper } from "./lib/helper.ts";
readFileSync("data/named.txt");
fsDefault.readFileSync("data/default.txt");
fsNamespace.readFileSync("data/namespace.txt");
require("fs").readFileSync("data/required.txt");
existsSync("data/absent.txt");
readdirSync("dir");
spawnSync("true", ["data/clang-input.S", "${join(root, "out", "previous.s")}", "-o", "out/a.out"]);
if (helper !== 1) process.exit(1);
`,
  );
  const { deps, probed } = trace(entry);
  for (const dep of [
    "f:data/named.txt",
    "f:data/default.txt",
    "f:data/namespace.txt",
    "f:data/required.txt",
    "f:data/clang-input.S",
    "f:lib/helper.ts",
    "f:main.ts",
    "p:data/absent.txt",
    "d:dir",
  ]) {
    expect(deps).toContain(dep);
  }
  expect(probed.get("p:data/absent.txt")).toBe(false);
  // saída da compilação e o próprio rastreador não são entrada
  expect(deps.some((dep) => dep.includes("out/") || dep.includes("trace-fs.ts"))).toBe(false);
});

test("estado: muda com conteúdo lido, arquivo criado onde havia ausência e nome novo no diretório; não muda com arquivo alheio", () => {
  const entry = write(
    "probe.ts",
    `import { readFileSync, existsSync, readdirSync } from "fs";
readFileSync("data/input.txt"); existsSync("data/optional.ts"); readdirSync("listed");
`,
  );
  write("data/input.txt", "v1");
  write("listed/a.txt", "a");
  write("unrelated.txt", "u1");
  const traced = trace(entry);
  const digest = () => new DepStates(root).digest(traced.deps);
  const base = digest();
  expect(digest()).toBe(base);

  write("unrelated.txt", "u2");
  expect(digest()).toBe(base);

  write("data/input.txt", "v2");
  const afterEdit = digest();
  expect(afterEdit).not.toBe(base);

  write("data/optional.ts", "export {};");
  const afterCreate = digest();
  expect(afterCreate).not.toBe(afterEdit);

  write("listed/b.txt", "b");
  expect(digest()).not.toBe(afterCreate);
});

test("estado: não grava se uma dependência foi escrita depois do início da compilação", () => {
  const input = write("race/input.txt", "v1");
  const entry = write("race.ts", `import { readFileSync } from "fs"; readFileSync("race/input.txt");\n`);
  const traced = trace(entry);
  const startedAtMs = Date.now() - 60_000;
  const states = new DepStates(root);
  const old = new Date(startedAtMs - 60_000);
  for (const dep of traced.deps.filter((d) => d.startsWith("f:"))) utimesSync(join(root, dep.slice(2)), old, old);
  expect(states.stableSince(traced, startedAtMs)).toBe(true);

  writeFileSync(input, "v2 escrito no meio");
  expect(new DepStates(root).stableSince(traced, startedAtMs)).toBe(false);
});

test("estado: sondagem que mudou de resposta desde a compilação impede a gravação", () => {
  const entry = write("late.ts", `import { existsSync } from "fs"; existsSync("late/created.ts");\n`);
  const traced = trace(entry);
  expect(traced.probed.get("p:late/created.ts")).toBe(false);
  write("late/created.ts", "export {};");
  expect(new DepStates(root).stableSince(traced, Date.now() + 60_000)).toBe(false);
});

test("armazém: devolve o gravado, lista variantes por prefixo e poda os menos usados pelo teto", () => {
  const file = join(root, "store", "cache.sqlite");
  const store = openBuildCacheStore({ file, maxBytes: 64 * 1024, maxAgeMs: 60_000 });
  store.put("result", "k1", JSON.stringify({ ok: 1 }));
  expect(JSON.parse(store.get("result", "k1")!)).toEqual({ ok: 1 });
  expect(store.get("result", "nada")).toBeNull();

  store.put("deps", "m:1", "a");
  store.put("deps", "m:2", "b");
  store.put("deps", "n:1", "c");
  expect(store.getByPrefix("deps", "m:", 10).map((row) => row.key).sort()).toEqual(["m:1", "m:2"]);

  // incompressível: cada entrada ocupa ~8 KB
  const noise = (seed: number) => Array.from({ length: 2048 }, (_, i) => ((i * 2654435761 + seed) >>> 0).toString(36)).join("");
  for (let i = 0; i < 40; i++) {
    store.put("result", `big${i}`, noise(i));
    Bun.sleepSync(1); // ordem de uso sem empate
  }
  store.get("result", "big0"); // usado agora: deve sobreviver
  const report = store.prune();
  expect(report.removed).toBeGreaterThan(0);
  expect(store.storedBytes()).toBeLessThanOrEqual(64 * 1024);
  expect(store.get("result", "big0")).not.toBeNull();
  expect(store.get("result", "big1")).toBeNull();
  store.close();
  removeStoreFiles(file);
});

test("árvore de processos: junta o rastreio do pai e do filho Bun; processo sem fim invalida", () => {
  write("tree/parent-input.txt", "p");
  write("tree/child-input.txt", "c");
  write("tree/child.ts", `import { readFileSync } from "fs"; readFileSync("tree/child-input.txt");\n`);
  const parent = write(
    "tree/parent.ts",
    `import { readFileSync } from "fs";
import { spawnSync } from "child_process";
readFileSync("tree/parent-input.txt");
const child = spawnSync("bun", ["run", "tree/child.ts"], { stdio: "inherit" });
if (child.status !== 0) process.exit(1);
`,
  );
  const dir = mkdtempSync(join(tmpdir(), "ntsc-tree-"));
  const proc = spawnSync("bun", [parent], {
    cwd: root,
    env: { ...process.env, BUN_OPTIONS: `--preload=${PRELOAD}`, NTSC_BUILD_TRACE_DIR: dir },
    encoding: "utf8",
  });
  expect(proc.status).toBe(0);
  const tree = readBuildTraceTree(dir);
  expect(tree).not.toBeNull();
  const { deps } = depsFromTrace(tree!, root, [dir]);
  expect(deps).toContain("f:tree/parent-input.txt");
  expect(deps).toContain("f:tree/child-input.txt");
  expect(deps).toContain("f:tree/child.ts");
  expect(tree!.spawns.some((spawn) => spawn.command === "bun" && spawn.args.includes("tree/child.ts"))).toBe(true);

  writeFileSync(join(dir, "999999.start"), "");
  expect(readBuildTraceTree(dir)).toBeNull();
  rmSync(dir, { recursive: true, force: true });
});

test("temporário do sistema: ignorado fora da raiz, nunca dentro dela (o snapshot mora no temporário)", () => {
  const outside = mkdtempSync(join(tmpdir(), "ntsc-scratch-"));
  writeFileSync(join(outside, "tmp.txt"), "t");
  write("inside.txt", "i");
  const trace = {
    version: 2 as const,
    cwd: root,
    reads: [join(outside, "tmp.txt"), join(root, "inside.txt")],
    probes: [],
    dirs: [],
    spawns: [],
  };
  const { deps } = depsFromTrace(trace, root, [], [tmpdir()]);
  expect(deps).toEqual(["f:inside.txt"]);
  rmSync(outside, { recursive: true, force: true });
});

test("chave de saída: mesmo asm e mesmo link valem a mesma chave mesmo com outro caminho de saída", () => {
  const cache = createCheckCompilerCache({
    root,
    dir: join(root, "cache-output", "v2"),
    enabled: true,
    verify: false,
    maxBytes: 1024 * 1024,
    harnessFiles: [],
    auditEntries: 3,
  });
  const runtime = write("runtime/native.S", "nop");
  const output = (name: string, asm: string, assembled: { command: string; args: string[]; cwd: string }[] = []) => {
    const outBase = join(root, "work", name);
    writeFileSync(`${outBase}.s`, asm);
    const tracePath = `${outBase}.trace.json`;
    writeFileSync(
      tracePath,
      JSON.stringify({
        version: 2,
        cwd: root,
        reads: [],
        probes: [],
        dirs: [],
        spawns: [...assembled, { command: "clang", args: [`${outBase}.s`, runtime, "-o", outBase], cwd: root }],
      }),
    );
    return { tracePath, asmPath: `${outBase}.s`, outBase, compileOutput: `Built: ${outBase}\n` };
  };
  mkdirSync(join(root, "work"), { recursive: true });
  const a = cache.outputKey({ id: 1 }, output("matrix-1-x", "mov x0, 1"));
  const b = cache.outputKey({ id: 1 }, output("matrix-7-x", "mov x0, 1"));
  const c = cache.outputKey({ id: 1 }, output("matrix-8-x", "mov x0, 2"));
  expect(a).not.toBeNull();
  expect(b).toBe(a);
  expect(c).not.toBe(a);
  const parts = [{ command: "xargs", args: ["-P", "4", "clang"], cwd: join(scratchRoot(), "7-assemble-x") }];
  expect(cache.outputKey({ id: 1 }, output("matrix-7-y", "mov x0, 1", parts))).toBe(a);
  writeFileSync(runtime, "nop; nop");
  expect(cache.outputKey({ id: 1 }, output("matrix-9-x", "mov x0, 1"))).not.toBe(a);

  let sampled = 0;
  // 10 entradas: 5% por chamada (teto); 1000 chamadas chegam ao limite de 3 com certeza prática.
  for (let i = 0; i < 1000; i++) if (cache.sampleAudit(10)) sampled += 1;
  expect(sampled).toBe(3);
  cache.finish();
});

test("pool quente: rastreio isolado por pedido, saída capturada, exceção vira status e worker morto cai para null e se recupera", async () => {
  const fileA = write("warm/a.txt", "aaa");
  const fileB = write("warm/b.txt", "bbbbb");
  const modulePath = write(
    "warm/command.ts",
    `import { readFileSync } from "fs";
export function fakeCompile(argv: string[], io: { stdout(t: string): void; stderr(t: string): void }): number {
  if (argv[0] === "exit") process.exit(3);
  if (argv[0] === "throw") throw new Error("boom");
  const text = readFileSync(argv[0]!, "utf8");
  io.stdout("li " + text);
  return text.length;
}
`,
  );
  const pool = new CompilePool({ size: 1, modulePath, exportName: "fakeCompile", cwd: root, timeoutMs: 30_000 });
  try {
    const traceA = join(root, "out", "warm-a.json");
    const traceB = join(root, "out", "warm-b.json");
    const a = await pool.run([fileA], traceA);
    expect(a?.status).toBe(3);
    expect(a?.stdout).toBe("li aaa");
    const b = await pool.run([fileB], traceB);
    expect(b?.status).toBe(5);
    const depsA = depsFromTrace(readBuildTrace(traceA)!, root, [join(root, "out")]).deps;
    const depsB = depsFromTrace(readBuildTrace(traceB)!, root, [join(root, "out")]).deps;
    expect(depsA).toContain("f:warm/a.txt");
    expect(depsA).not.toContain("f:warm/b.txt");
    expect(depsB).toContain("f:warm/b.txt");
    expect(depsB).not.toContain("f:warm/a.txt");
    // o módulo carregado no 1º pedido continua sendo dependência do 2º
    expect(depsB).toContain("f:warm/command.ts");

    const thrown = await pool.run(["throw"], null);
    expect(thrown?.status).toBe(70);
    expect(thrown?.stderr).toContain("boom");

    expect(await pool.run(["exit"], null)).toBeNull();
    expect((await pool.run([fileA], null))?.status).toBe(3);
    expect(pool.fallbacks).toBe(1);
  } finally {
    pool.close();
  }
});

/**
 * Estado de módulo mutado no que roda dentro de uma compilação. Num processo
 * que compila várias vezes (worker quente, hot reload) ele passa de uma
 * compilação para a outra. Achado novo: classificar aqui (seguro, ou zerar em
 * `resetCompilerProcessState`) antes de ligar o worker quente.
 */
const KNOWN_MODULE_STATE: Record<string, string> = {
  "packages/ts-native-compiler/src/features/ffi/bindings.ts#registeredPointerTypeAliases": "ZERAR: os aliases de um projeto ficam para o próximo (o reset já existe)",
  "packages/ts-native-compiler/src/features/async/index.ts#hostJobsFunctionName": "ZERAR: o provider registra a função e ninguém limpa; só tem efeito num programa que a declara",
  "packages/ts-native-compiler/src/features/async/index.ts#hostRejectedFunctionName": "ZERAR: idem, a função que recebe a rejeição sem dono",
  "packages/ts-native-compiler/src/ir/source-place.ts#owners": "ZERAR: fica velho se um package.json nascer ou sumir entre duas compilações; só muda o caminho escrito numa mensagem",
  "packages/ts-native-compiler/src/features/timers/index.ts#hostTickFunctionName": "ZERAR: o provider registra o tick e ninguém limpa",
  "packages/ts-native-compiler/src/features/timers/index.ts#hostTickInvalidateFunctionName": "ZERAR: idem",
  "packages/ts-native-compiler/src/features/timers/index.ts#hostTickFailedFunctionName": "ZERAR: idem",
  "packages/ts-native-compiler/src/pipeline/workspace-modules.ts#compilerWorkspaceCache": "ZERAR: fica velho se um package.json mudar e esconde a leitura do rastreio",
  "packages/ts-native-asm/src/exported-symbols.ts#registeredPrefixes": "ZERAR: `--export-prefix` acumula (o reset já existe)",
  "packages/ts-native-compiler/src/parser/lower.ts#PRIMITIVE_DISPATCHED": "seguro: WeakSet por nó do TypeScript, nós novos a cada compilação",
  "packages/ts-native-compiler/src/parser/lower.ts#activeLocSourceFile": "seguro: redefinido no início de cada lowering",
  "packages/ts-native-asm/src/arch/arm64.ts#arm64": "seguro: backend sem estado (métodos puros)",
  "packages/ts-native-compiler/src/pipeline/lib-source-cache.ts#libSourceFiles":
    "seguro: SourceFile imutável dos lib.*.d.ts do pacote typescript (caminho versionado), chave pelas opções que afetam parse/bind; NÃO zerar entre compilações (é o ganho do worker quente)",
  "packages/ts-native-compiler/src/pipeline/lib-source-cache.ts#stats":
    "seguro: só contadores de acerto/falha do cache acima, lidos pelo teste de custo em tests/compiler.test.ts; não afetam a saída",
  "packages/ts-native-asm/src/post/arm64-allocation.ts#shapes": "seguro: a forma da linha decide a leitura inteira dela, e a tabela tem teto",
  "packages/ts-native-compiler/src/llvm/emitter/context.ts#arities": "seguro: WeakMap pela lista de funções do programa, nova a cada compilação",
  "packages/ts-native-asm/src/post/x86_64-allocation.ts#cache": "seguro: o texto da linha decide a leitura inteira dela",
  "packages/ts-native-asm/src/post/cfg-liveness.ts#parseCache": "seguro: idem, e a tabela tem teto",
  "packages/ts-native-asm/src/post/index.ts#postPassStats": "seguro: só contadores; não afetam a saída",
  "packages/ts-native-asm/src/post/register-allocation.ts#allocationStats": "seguro: só contadores; não afetam a saída",
  "packages/ts-native-compiler/src/ir/source-node.ts#generated": "seguro: WeakSet por arquivo do TypeScript, novo a cada compilação",
  "packages/ts-native-compiler/src/ir/source-node.ts#nodeOf": "seguro: WeakMap por posição do IR, nova a cada compilação",
  "packages/ts-native-compiler/src/llvm/emitter/numeric/tree.ts#nextId": "seguro: só identidade de variável; o número não vai para o assembly",
  "packages/ts-native-compiler/src/features/android/sdk.ts#library": "seguro: o android.jar do SDK instalado, só lido",
  "packages/ts-native-compiler/src/features/apple/sdk.ts#sdks": "seguro: caminho e versão do SDK do Xcode, por plataforma",
  "packages/ts-native-compiler/src/features/apple/sdk.ts#indexes": "seguro: a chave tem o SDK, a versão e o framework",
  "packages/ts-native-compiler/src/features/c/sdk.ts#indexes": "seguro: a chave tem o SDK, a versão e o cabeçalho",
  "packages/ts-native-compiler/src/pipeline/cache-root.ts#mine": "seguro: as pastas de trabalho deste processo, para tirar no fim",
  "packages/ts-native-compiler/src/pipeline/cache-root.ts#removesAtExit": "seguro: só diz que o fim do processo já tem quem limpe",
  "packages/ts-native-compiler/src/pipeline/cache-root.ts#sweepAtExit": "seguro: idem",
  "packages/ts-native-ui-app/src/app-sources.ts#TABS": "seguro: expressão sem `g`, que não guarda posição",
  "packages/ts-native-ui-app/src/app-sources.ts#DRAWER": "seguro: expressão sem `g`, que não guarda posição",
  "packages/ts-native-ui-app/src/packages.ts#folders": "seguro: onde está instalado cada pacote da família",
  "packages/ts-native-compiler/src/pipeline/tsx.ts#automaticRuntimes": "seguro: WeakMap por arquivo do TypeScript, novo a cada compilação",
  "packages/ts-native-compiler/src/pipeline/tsx.ts#componentCalls": "seguro: WeakMap por arquivo do TypeScript, novo a cada compilação",
  "packages/ts-native-compiler/src/pipeline/tsx.ts#reactiveBindings": "seguro: WeakMap por arquivo do TypeScript, novo a cada compilação",
  "packages/ts-native-compiler/src/features/date/resolve-pass.ts#locsOfFile": "seguro: WeakMap por arquivo do TypeScript, com o verificador que o leu",
  "packages/ts-native-compiler/src/features/json/resolve-pass.ts#TYPE_IDS": "seguro: WeakMap por tipo do TypeScript, novo a cada compilação",
  "packages/ts-native-compiler/src/features/json/resolve-pass.ts#nextTypeId": "seguro: só distingue um tipo de outro dentro da compilação",
  "packages/ts-native-compiler/src/parser/private-name.ts#classMarks": "seguro: WeakMap por arquivo do TypeScript, novo a cada compilação",
  "packages/ts-native-compiler/src/strict/static-private.ts#extendedClasses": "seguro: WeakMap por programa do TypeScript",
  "packages/ts-native-compiler/src/live/load-image.ts#imageNames": "seguro: é do programa compilado, não do compilador",
  "packages/ts-native-compiler/src/reuse/trace-state.ts#dirs": "seguro: é o próprio rastreio, zerado a cada pedido",
  "packages/ts-native-compiler/src/reuse/trace-state.ts#probes": "seguro: idem",
  "packages/ts-native-compiler/src/reuse/trace-state.ts#reads": "seguro: idem",
  "packages/ts-native-compiler/src/reuse/trace-state.ts#spawns": "seguro: idem",
  "packages/ts-native-compiler/src/reuse/trace-state.ts#save": "seguro: o worker quente não o usa, só o processo de uma compilação",
  "packages/ts-native-ui-app/src/app-font-module.ts#written": "seguro: a chave tem o conteúdo da fonte e tudo o mais que entra no texto",
  "packages/ts-native-ui-app/src/app-font-module.ts#opened": "seguro: a chave é o resumo do conteúdo da fonte",
  "packages/ts-native-ui-app/src/app-sources.ts#BAR": "seguro: expressão sem `g`, que não guarda posição",
  "packages/ts-native-ui-app/src/app-sources.ts#DRAWN": "seguro: a posição volta a zero antes de cada texto",
  "packages/ts-native-ui-app/src/app-sources.ts#drawnBy": "seguro: WeakMap pela lista dos textos do app, nova a cada leitura",
  "packages/ts-native-ui-app/src/check-css.ts#WIDE": "seguro: lista fixa, só lida",
  "packages/ts-native-ui-app/src/check-css.ts#columns": "seguro: tabela fixa do motor, montada uma vez",
  "packages/ts-native-ui-app/src/font-bake/bake.ts#wordPoints": "seguro: só distingue uma palavra de outra; a fonte e o texto do mesmo processo usam o mesmo ponto",
  "packages/ts-native-compiler/src/cli.ts#view": "seguro: a linha de andamento do terminal; não afeta a saída",
  "packages/ts-native-compiler/src/features/intl/locales.ts#cited": "seguro: WeakMap por verificador do TypeScript, novo a cada compilação",
  "packages/ts-native-compiler/src/strict/unknown-names.ts#whole": "seguro: a biblioteca do pacote typescript instalado, a mesma para todo programa",
};

test("estado de módulo mutado do compilador: só o já classificado (guarda do worker quente)", () => {
  const repo = join(import.meta.dir, "..", "..");
  const { dirs, runtimeFiles } = compilerProcessSources(repo);
  const found = findModuleState(repo, dirs, runtimeFiles).map((finding) => `${finding.id} (${finding.how}, linha ${finding.line})`);
  const unknown = found.filter((line) => !(line.split(" ")[0]! in KNOWN_MODULE_STATE));
  expect(unknown).toEqual([]);
});
