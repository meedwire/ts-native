/**
 * Preload do Bun que rastreia as entradas de uma compilação:
 *
 *   NTSC_BUILD_TRACE_OUT=<arquivo.json> bun --preload=packages/ts-native-compiler/src/reuse/trace-preload.ts cli.ts compile ...
 *
 * ou, para uma árvore de processos (ex.: `bun test` que chama o compilador):
 *
 *   BUN_OPTIONS="--preload=<este arquivo>" NTSC_BUILD_TRACE_DIR=<dir> bun test ...
 *
 * Sempre `--preload=X` (com `=`): `--preload X` engole o argumento seguinte e
 * `bun --preload X run a.ts` imprime o uso em vez de rodar.
 *
 * em que cada processo Bun descendente grava `<dir>/<pid>.json` e, ao
 * começar, `<dir>/<pid>.start`: início sem fim = rastreio incompleto.
 *
 * Sem nenhuma das duas variáveis não faz nada. Com uma delas:
 * - troca `fs`/`child_process` por `trace-fs.ts`/`trace-child-process.ts` nos
 *   módulos fora de `node_modules` (pega `import { readFileSync } from "fs"`,
 *   que um monkeypatch no objeto não pega);
 * - aplica as mesmas funções no objeto CommonJS (o `typescript` usa `require("fs")`);
 * - ao sair, grava `reads/probes/dirs` + todo módulo carregado + os
 *   `package.json`/`tsconfig.json` que o Bun consulta por conta própria para
 *   resolver e transpilar.
 *
 * O compilador não sabe que está sendo rastreado: o ponto de extensão é o
 * próprio runtime, não um nome no compilador.
 */
import cjsChildProcess from "node:child_process";
import cjsFs, { readFileSync, writeFileSync } from "node:fs";
import { join, sep } from "node:path";
import { tracedChildProcessFunctions } from "./trace-child-process.ts";
import { tracedFsFunctions } from "./trace-fs.ts";
import { collectBuildTrace, endBuildTrace, recordRead, whenTraced } from "./trace-state.ts";

const traceDir = process.env.NTSC_BUILD_TRACE_DIR;
const out = traceDir ? join(traceDir, `${process.pid}.json`) : process.env.NTSC_BUILD_TRACE_OUT;
// Worker quente (`compile-worker.ts`): shims ativos, rastreio gravado por pedido.
const worker = process.env.NTSC_BUILD_TRACE_WORKER === "1";
// Arquivo único é deste processo: um filho Bun que herdasse a variável o sobrescreveria.
delete process.env.NTSC_BUILD_TRACE_OUT;
delete process.env.NTSC_BUILD_TRACE_WORKER;

if (out || worker) {
  if (traceDir) writeFileSync(join(traceDir, `${process.pid}.start`), "");
  const here = import.meta.dir;
  const shims: Record<string, string> = {
    fs: join(here, "trace-fs.ts"),
    child_process: join(here, "trace-child-process.ts"),
  };
  const specifier = /(\bfrom\s*|\bimport\s*\(\s*|\brequire\s*\(\s*)(["'])(?:node:)?(fs|child_process)\2/g;
  const loaders: Record<string, "ts" | "tsx" | "js" | "jsx"> = {
    ts: "ts",
    mts: "ts",
    tsx: "tsx",
    js: "js",
    mjs: "js",
    jsx: "jsx",
  };

  Bun.plugin({
    name: "ntsc-build-trace",
    setup(build) {
      // Síncrono: um onLoad assíncrono torna o módulo "async" e quebra quem o
      // carrega por require() (o compilador carrega features assim).
      build.onLoad({ filter: /^(?!.*[\\/]node_modules[\\/]).*\.(?:m?[jt]sx?)$/ }, (args) => {
        const extension = args.path.slice(args.path.lastIndexOf(".") + 1);
        const contents = readFileSync(args.path, "utf8");
        if (args.path.startsWith(here + sep)) return { contents, loader: loaders[extension] ?? "ts" };
        return {
          contents: contents.replace(specifier, (_match, head: string, quote: string, name: string) =>
            `${head}${quote}${shims[name]}${quote}`,
          ),
          loader: loaders[extension] ?? "ts",
        };
      });
    },
  });

  Object.assign(cjsFs, tracedFsFunctions);
  Object.assign(cjsChildProcess, tracedChildProcessFunctions);
  const bunFile = Bun.file;
  Bun.file = ((path: unknown, options?: BlobPropertyBag) => {
    if (typeof path === "string" || path instanceof URL) recordRead(path);
    return bunFile(path as string, options);
  }) as typeof Bun.file;

  if (out) {
    whenTraced(() => { writeFileSync(out, `${JSON.stringify(collectBuildTrace(Object.keys(require.cache)))}\n`); });
    process.on("exit", endBuildTrace);
  }
}
