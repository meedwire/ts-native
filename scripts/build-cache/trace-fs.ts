/**
 * `fs` rastreado: mesmo comportamento do `node:fs`, e cada leitura, sondagem
 * ou listagem vai para `trace-state.ts`. O preload troca `"fs"`/`"node:fs"`
 * por este arquivo nos módulos do repositório e aplica as mesmas funções no
 * objeto CommonJS (o `typescript` lê os fontes por `require("fs")`).
 */
import * as real from "node:fs";
import { isMissingError, recordDir, recordProbe, recordRead } from "./trace-state.ts";

export * from "node:fs";

type AnyFn = (...args: any[]) => any;

// Originais capturados antes de o preload mexer no objeto CommonJS.
const original = {
  readFileSync: real.readFileSync as AnyFn,
  existsSync: real.existsSync as AnyFn,
  statSync: real.statSync as AnyFn,
  lstatSync: real.lstatSync as AnyFn,
  accessSync: real.accessSync as AnyFn,
  readdirSync: real.readdirSync as AnyFn,
  realpathSync: real.realpathSync as AnyFn,
  realpathSyncNative: real.realpathSync.native as AnyFn,
  openSync: real.openSync as AnyFn,
};

function probing(fn: AnyFn, onOk: (path: unknown, result: any) => void): AnyFn {
  return function (this: unknown, path: unknown, ...rest: unknown[]) {
    let result: any;
    try {
      result = fn.call(this, path, ...rest);
    } catch (error) {
      if (isMissingError(error)) recordProbe(path, false);
      throw error;
    }
    onOk(path, result);
    return result;
  };
}

export const readFileSync = probing(original.readFileSync, (path) => recordRead(path)) as typeof real.readFileSync;

export const existsSync = function (path: unknown): boolean {
  const exists = original.existsSync(path) as boolean;
  recordProbe(path, exists);
  return exists;
} as typeof real.existsSync;

// `statSync(p, { throwIfNoEntry: false })` devolve undefined em vez de lançar.
export const statSync = probing(original.statSync, (path, stats) => recordProbe(path, stats !== undefined)) as typeof real.statSync;
export const lstatSync = probing(original.lstatSync, (path, stats) => recordProbe(path, stats !== undefined)) as typeof real.lstatSync;
export const accessSync = probing(original.accessSync, (path) => recordProbe(path, true)) as typeof real.accessSync;
export const readdirSync = probing(original.readdirSync, (path) => recordDir(path)) as typeof real.readdirSync;

export const realpathSync = probing(original.realpathSync, (path) => recordProbe(path, true)) as typeof real.realpathSync;
realpathSync.native = probing(original.realpathSyncNative, (path) => recordProbe(path, true)) as typeof real.realpathSync.native;

export const openSync = function (this: unknown, path: unknown, flags?: unknown, ...rest: unknown[]) {
  let fd: number;
  try {
    fd = original.openSync.call(this, path, flags, ...rest) as number;
  } catch (error) {
    if (isMissingError(error)) recordProbe(path, false);
    throw error;
  }
  const readOnly =
    flags === undefined || flags === "r" || flags === "rs" || flags === "sr" || flags === real.constants.O_RDONLY;
  if (readOnly) recordRead(path);
  else recordProbe(path, true);
  return fd;
} as typeof real.openSync;

/** As funções acima, para aplicar no objeto CommonJS de `fs`. */
export const tracedFsFunctions = {
  readFileSync,
  existsSync,
  statSync,
  lstatSync,
  accessSync,
  readdirSync,
  realpathSync,
  openSync,
};

const cjs = (real as unknown as { default: typeof real }).default;
export default { ...cjs, ...tracedFsFunctions };
