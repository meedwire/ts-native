/**
 * Worker quente: carrega UMA vez uma função de comando (ex.: `runCompileCommand`
 * do `cli.ts`) e atende pedidos em sequência, sem pagar a partida do Bun, a
 * carga do compilador e o resto do custo fixo a cada compilação.
 *
 *   NTSC_BUILD_TRACE_WORKER=1 bun --preload=packages/ts-native-compiler/src/reuse/trace-preload.ts \
 *     scripts/build-cache/compile-worker.ts <módulo> <export>
 *
 * Protocolo: um pedido JSON por linha no stdin `{ id, argv, traceOut }`; uma
 * resposta JSON por linha no fd 3 `{ id, status, stdout, stderr, elapsedMs }`
 * (fd próprio: saída solta do compilador no stdout não corrompe o protocolo).
 * A função recebe `(argv, io)` e devolve o status de saída; não pode chamar
 * `process.exit` (o worker morre e o pool cai para o processo novo).
 *
 * Cada pedido é rastreado à parte (`resetBuildTrace` antes, `collectBuildTrace`
 * depois). Isso só é correto se o comando não guardar, entre pedidos, nada
 * que dependa do que leu: o comando zera o estado de processo do compilador
 * no início (ver `resetCompilerProcessState`).
 */
import { writeFileSync, writeSync } from "node:fs";
import { createInterface } from "node:readline";
import { collectBuildTrace, resetBuildTrace } from "../../packages/ts-native-compiler/src/reuse/trace-state.ts";

export interface CommandIo {
  stdout(text: string): void;
  stderr(text: string): void;
}

export type WarmCommand = (argv: string[], io: CommandIo) => number | Promise<number>;

interface Request {
  id: number;
  argv: string[];
  traceOut: string | null;
}

const [modulePath, exportName] = process.argv.slice(2);
if (!modulePath || !exportName) {
  console.error("uso: compile-worker.ts <módulo> <export>");
  process.exit(2);
}
const command = (await import(modulePath))[exportName] as WarmCommand | undefined;
if (typeof command !== "function") {
  console.error(`compile-worker: ${modulePath} não exporta a função ${exportName}`);
  process.exit(2);
}

for await (const line of createInterface({ input: process.stdin })) {
  if (line.trim().length === 0) continue;
  const request = JSON.parse(line) as Request;
  resetBuildTrace();
  let stdout = "";
  let stderr = "";
  let status: number;
  const start = performance.now();
  try {
    status = await command(request.argv, {
      stdout: (text) => {
        stdout += text;
      },
      stderr: (text) => {
        stderr += text;
      },
    });
  } catch (error) {
    status = 70;
    stderr += `${error instanceof Error ? (error.stack ?? error.message) : String(error)}\n`;
  }
  const elapsedMs = performance.now() - start;
  if (request.traceOut) {
    writeFileSync(request.traceOut, `${JSON.stringify(collectBuildTrace(Object.keys(require.cache), import.meta.dir))}\n`);
  }
  writeSync(3, `${JSON.stringify({ id: request.id, status, stdout, stderr, elapsedMs })}\n`);
}
