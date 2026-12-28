/**
 * Estado do rastreio de entradas de UM processo de compilação.
 *
 * Quem lê é o `trace-preload.ts` (ao sair) e quem escreve são os shims
 * `trace-fs.ts` e `trace-child-process.ts`, que o preload põe no lugar de
 * `fs`/`child_process` nos módulos do repositório. O resultado é a lista exata
 * de arquivos que a compilação leu, sondou ou listou: é a chave do cache do
 * check e é o conjunto que o hot reload vigia.
 */
import { existsSync } from "node:fs";
import { dirname, isAbsolute, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

export const BUILD_TRACE_VERSION = 2;

export interface BuildTraceFile {
  version: typeof BUILD_TRACE_VERSION;
  cwd: string;
  /** Arquivos cujo CONTEÚDO o processo usou: lidos, carregados como módulo ou passados a um processo filho. */
  reads: string[];
  /** Caminhos sondados por existência: `true` existia, `false` não existia. */
  probes: Array<[string, boolean]>;
  /** Diretórios listados (o resultado depende de quais nomes existem). */
  dirs: string[];
  /** Processos filhos, na ordem: o link (clang) e o que mais a compilação chamar. */
  spawns: TracedSpawn[];
}

export interface TracedSpawn {
  command: string;
  args: string[];
  cwd: string;
}

const reads = new Set<string>();
const probes = new Map<string, boolean>();
const dirs = new Set<string>();
const spawns: TracedSpawn[] = [];

/** Caminho absoluto de um argumento de `fs`; `null` para descritor ou tipo desconhecido. */
export function tracedPath(value: unknown): string | null {
  let path: string;
  if (typeof value === "string") path = value;
  else if (value instanceof URL) {
    if (value.protocol !== "file:") return null;
    path = fileURLToPath(value);
  } else if (value instanceof Uint8Array) path = Buffer.from(value).toString("utf8");
  else return null;
  if (path.length === 0) return null;
  return isAbsolute(path) ? resolve(path) : resolve(process.cwd(), path);
}

export function recordRead(value: unknown): void {
  const path = tracedPath(value);
  if (path !== null) reads.add(path);
}

export function recordProbe(value: unknown, exists: boolean): void {
  const path = tracedPath(value);
  // A primeira resposta é a que a compilação viu; não sobrescrever.
  if (path !== null && !probes.has(path)) probes.set(path, exists);
}

export function recordDir(value: unknown): void {
  const path = tracedPath(value);
  if (path !== null) dirs.add(path);
}

export function recordSpawn(command: unknown, args: unknown, cwd: string): void {
  spawns.push({
    command: String(command),
    args: Array.isArray(args) ? args.map((arg) => String(arg)) : [],
    cwd,
  });
}

/** Erro de "não existe": a ausência também é entrada da compilação. */
export function isMissingError(error: unknown): boolean {
  const code = (error as { code?: unknown } | null)?.code;
  return code === "ENOENT" || code === "ENOTDIR";
}

/** Zera o rastreio: um processo que compila várias vezes (worker quente) rastreia cada pedido à parte. */
export function resetBuildTrace(): void {
  reads.clear();
  probes.clear();
  dirs.clear();
  spawns.length = 0;
}

/**
 * Rastreio do processo até aqui: o que os shims gravaram, mais todo módulo
 * carregado (`require.cache`, ESM incluso) e os `package.json`/`tsconfig.json`/
 * `bunfig.toml` que o Bun consulta sozinho para resolver e transpilar esses
 * módulos. `exclude`: outra pasta que não é da compilação, além da do próprio rastreador.
 */
export function collectBuildTrace(moduleFiles: string[], exclude?: string): BuildTraceFile {
  const outside = [import.meta.dir, ...exclude === undefined ? [] : [exclude]];
  const modules = moduleFiles.filter((path) => path.startsWith(sep) && !outside.some((folder) => path.startsWith(folder + sep)));
  const consulted = new Set<string>();
  for (const module of modules) {
    if (module.includes(`${sep}node_modules${sep}`)) continue;
    for (let dir = dirname(module); !consulted.has(dir); dir = dirname(dir)) {
      consulted.add(dir);
      for (const name of ["package.json", "tsconfig.json", "bunfig.toml"]) {
        const path = join(dir, name);
        if (existsSync(path)) recordRead(path);
        else recordProbe(path, false);
      }
      if (dirname(dir) === dir) break;
    }
  }
  return snapshotBuildTrace(modules);
}

let save: (() => void) | undefined;
/** `write` grava o rastreio, uma vez só: ao sair, ou antes, quando o processo diz que a compilação acabou. */
export function whenTraced(write: () => void): void { save = write; }
/** O que se lê daqui em diante não é da compilação (o processo de `--live` fica). Sem rastreio não faz nada. */
export function endBuildTrace(): void {
  save?.();
  save = undefined;
}

export function snapshotBuildTrace(extraReads: Iterable<string>): BuildTraceFile {
  for (const path of extraReads) recordRead(path);
  return {
    version: BUILD_TRACE_VERSION,
    cwd: process.cwd(),
    reads: [...reads].sort(),
    probes: [...probes].sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0)),
    dirs: [...dirs].sort(),
    spawns: [...spawns],
  };
}
