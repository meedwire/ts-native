/**
 * `child_process` rastreado: o link chama o clang com arquivos do repositório
 * (fontes nativas do runtime, objetos). Todo argumento que é um arquivo
 * existente vira leitura da compilação. Comandos em string (`exec`,
 * `execSync`) não são analisados.
 */
import * as real from "node:child_process";
import { statSync } from "node:fs";
import { resolve } from "node:path";
import { recordRead, recordSpawn } from "./trace-state.ts";

export * from "node:child_process";

type AnyFn = (...args: any[]) => any;

const original = {
  spawnSync: real.spawnSync as AnyFn,
  spawn: real.spawn as AnyFn,
  execFileSync: real.execFileSync as AnyFn,
  execFile: real.execFile as AnyFn,
};

function recordFileArguments(file: unknown, args: unknown, options: unknown): void {
  const cwdOption = (Array.isArray(args) ? options : args) as { cwd?: unknown } | null | undefined;
  const cwd = typeof cwdOption?.cwd === "string" ? cwdOption.cwd : process.cwd();
  recordSpawn(file, args, cwd);
  if (!Array.isArray(args)) return;
  for (const arg of args) {
    if (typeof arg !== "string" || arg.length === 0 || arg.startsWith("-")) continue;
    const path = resolve(cwd, arg);
    try {
      if (statSync(path).isFile()) recordRead(path);
    } catch {
      // não é arquivo: argumento comum
    }
  }
}

function tracing(fn: AnyFn): AnyFn {
  return function (this: unknown, file: unknown, args?: unknown, options?: unknown, ...rest: unknown[]) {
    recordFileArguments(file, args, options);
    return fn.call(this, file, args, options, ...rest);
  };
}

export const spawnSync = tracing(original.spawnSync) as typeof real.spawnSync;
export const spawn = tracing(original.spawn) as typeof real.spawn;
export const execFileSync = tracing(original.execFileSync) as typeof real.execFileSync;
export const execFile = tracing(original.execFile) as typeof real.execFile;

export const tracedChildProcessFunctions = { spawnSync, spawn, execFileSync, execFile };

const cjs = (real as unknown as { default: typeof real }).default;
export default { ...cjs, ...tracedChildProcessFunctions };
