/**
 * Dependências de uma compilação a partir do rastreio (`trace-preload.ts`),
 * e o estado atual delas no disco.
 *
 * Uma dependência é `<tipo>:<caminho>`, caminho relativo à raiz quando está
 * dentro dela (o snapshot do check roda numa cópia da árvore e reaproveita):
 * - `f`: conteúdo (sha256); arquivo de `node_modules/.bun/<pkg>@<versão>/` é
 *   imutável e vale pelo caminho;
 * - `p`: existência (arquivo, diretório ou ausente);
 * - `d`: nomes de um diretório listado.
 */
import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync, realpathSync, statSync, type Stats } from "node:fs";
import { isAbsolute, relative, resolve, sep } from "node:path";
import { BUILD_TRACE_VERSION, type BuildTraceFile } from "./trace-state.ts";

export type Dep = string;

export function readBuildTrace(file: string): BuildTraceFile | null {
  try {
    const trace = JSON.parse(readFileSync(file, "utf8")) as BuildTraceFile;
    return trace.version === BUILD_TRACE_VERSION ? trace : null;
  } catch {
    return null;
  }
}

/**
 * Junta os rastreios de uma árvore de processos (`NTSC_BUILD_TRACE_DIR`).
 * `null` se algum processo começou e não gravou o fim (morto, timeout):
 * faltaria dependência, então não serve de chave.
 */
export function readBuildTraceTree(dir: string): BuildTraceFile | null {
  let names: string[];
  try {
    names = readdirSync(dir);
  } catch {
    return null;
  }
  const started = names.filter((name) => name.endsWith(".start"));
  if (started.length === 0) return null;
  const traces: BuildTraceFile[] = [];
  for (const start of started) {
    const trace = readBuildTrace(resolve(dir, start.replace(/\.start$/, ".json")));
    if (!trace) return null;
    traces.push(trace);
  }
  const probes = new Map<string, boolean>();
  for (const trace of traces) for (const [path, exists] of trace.probes) if (!probes.has(path)) probes.set(path, exists);
  return {
    version: BUILD_TRACE_VERSION,
    cwd: traces[0]!.cwd,
    reads: [...new Set(traces.flatMap((trace) => trace.reads))].sort(),
    probes: [...probes].sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0)),
    dirs: [...new Set(traces.flatMap((trace) => trace.dirs))].sort(),
    spawns: traces.flatMap((trace) => trace.spawns),
  };
}

/**
 * Lista ordenada e sem repetição. `ignore`: prefixos absolutos fora da
 * compilação (diretório de saída, o próprio rastreador). `scratch`: prefixos
 * ignorados só FORA da raiz (o temporário do sistema: o snapshot do check
 * mora dentro dele e a raiz nunca pode sumir da chave).
 */
export interface TracedDeps {
  deps: Dep[];
  /** O que a compilação viu em cada sondagem `p` (para conferir na hora de gravar). */
  probed: Map<Dep, boolean>;
}

export function depsFromTrace(
  trace: BuildTraceFile,
  root: string,
  ignore: string[],
  scratch: string[] = [],
): TracedDeps {
  const expand = (list: string[]): string[] => [...new Set(list.flatMap((prefix) => [prefix, realpathOr(prefix)]))];
  const under = (path: string, prefix: string): boolean =>
    path === prefix || path.startsWith(prefix.endsWith(sep) ? prefix : prefix + sep);
  const prefixes = expand(ignore);
  const scratchPrefixes = expand(scratch);
  const rootPrefixes = expand([root]);
  const ignored = (path: string): boolean =>
    prefixes.some((prefix) => under(path, prefix)) ||
    (scratchPrefixes.some((prefix) => under(path, prefix)) && !rootPrefixes.some((prefix) => under(path, prefix)));
  // O processo rastreado vê caminhos reais (/private/var no macOS); a raiz
  // pode chegar pelo link (/var). Relativo a qualquer uma das duas.
  const roots = [...new Set([root, realpathOr(root)])];
  const name = (path: string): string => {
    for (const base of roots) {
      const rel = relative(base, path);
      if (rel.length > 0 && !rel.startsWith("..") && !isAbsolute(rel)) return rel;
    }
    return path;
  };
  const deps = new Set<Dep>();
  const probed = new Map<Dep, boolean>();
  const read = new Set<string>();
  for (const path of trace.reads) {
    if (ignored(path)) continue;
    read.add(path);
    deps.add(`f:${name(path)}`);
  }
  for (const [path, exists] of trace.probes) {
    if (ignored(path) || read.has(path)) continue;
    const dep = `p:${name(path)}`;
    deps.add(dep);
    probed.set(dep, exists);
  }
  for (const path of trace.dirs) {
    if (!ignored(path)) deps.add(`d:${name(path)}`);
  }
  return { deps: [...deps].sort(), probed };
}

function realpathOr(path: string): string {
  try {
    return realpathSync(path);
  } catch {
    return path;
  }
}

const IMMUTABLE_PACKAGE = /[\\/]node_modules[\\/]\.bun[\\/][^\\/]+@[^\\/]+[\\/]/;

interface Observed {
  state: string;
  mtimeMs: number;
  size: number;
}

/**
 * Estado das dependências, memorizado por execução. `stableSince` confere que
 * nada mudou desde que a compilação começou (outro agente editando no meio):
 * só então o resultado pode ser gravado com este estado.
 */
export class DepStates {
  private readonly memo = new Map<Dep, Observed>();

  constructor(private readonly root: string) {}

  private abs(dep: Dep): string {
    const path = dep.slice(2);
    return isAbsolute(path) ? path : resolve(this.root, path);
  }

  private observe(dep: Dep): Observed {
    const path = this.abs(dep);
    const kind = dep[0];
    let stats: Stats | undefined;
    try {
      stats = statSync(path);
    } catch {
      return { state: "-", mtimeMs: 0, size: -1 };
    }
    const base = { mtimeMs: stats.mtimeMs, size: stats.size };
    if (kind === "p") return { state: stats.isDirectory() ? "D" : "F", ...base };
    if (kind === "d") {
      if (!stats.isDirectory()) return { state: "F", ...base };
      const names = readdirSync(path).sort().join("\0");
      return { state: createHash("sha256").update(names).digest("hex"), ...base };
    }
    if (IMMUTABLE_PACKAGE.test(path)) return { state: "pkg", ...base };
    if (!stats.isFile()) return { state: stats.isDirectory() ? "D" : "?", ...base };
    return { state: createHash("sha256").update(readFileSync(path)).digest("hex"), ...base };
  }

  state(dep: Dep): string {
    let observed = this.memo.get(dep);
    if (!observed) {
      observed = this.observe(dep);
      this.memo.set(dep, observed);
    }
    return observed.state;
  }

  /** Resumo do estado de todas as dependências (entra na chave do resultado). */
  digest(deps: Dep[]): string {
    const hash = createHash("sha256");
    for (const dep of deps) {
      hash.update(dep);
      hash.update("\0");
      hash.update(this.state(dep));
      hash.update("\n");
    }
    return hash.digest("hex");
  }

  /**
   * Verdadeiro se o estado que seria gravado é o que a compilação viu: nenhum
   * arquivo lido ou diretório listado foi escrito depois de `startedAtMs`, o
   * memorizado ainda vale e cada sondagem dá a mesma resposta que deu à
   * compilação. Falso (outro agente editou no meio): não gravar.
   */
  stableSince({ deps, probed }: TracedDeps, startedAtMs: number): boolean {
    for (const dep of deps) {
      const path = this.abs(dep);
      if (dep[0] === "p") {
        const exists = this.state(dep) !== "-";
        if (exists !== (probed.get(dep) ?? exists) || existsSync(path) !== exists) return false;
        continue;
      }
      const before = this.memo.get(dep);
      if (dep[0] === "f" && IMMUTABLE_PACKAGE.test(path)) continue;
      let now: Stats | undefined;
      try {
        now = statSync(path);
      } catch {
        now = undefined;
      }
      if (now && now.mtimeMs >= startedAtMs) return false;
      if (!before) {
        this.state(dep);
        continue;
      }
      if (!now) {
        if (before.state !== "-") return false;
        continue;
      }
      if (before.state === "-" || now.mtimeMs !== before.mtimeMs || now.size !== before.size) return false;
    }
    return true;
  }
}
