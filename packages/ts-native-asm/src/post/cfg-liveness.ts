/**
 * CFG por funcao + vivacidade para tras sobre o texto asm arm64 (ver `arm64-parse.ts`).
 *
 * `buildFunction` devolve `{ ok: false, reason }` diante de QUALQUER linha que o parser nao modela; o chamador
 * deixa a funcao intacta. A vivacidade e por instrucao, sobre a mascara x0..x30.
 */
import { ALL_GP, RET_USES, parseArm64Line, type Arm64Insn, type ParsedLine } from "./arm64-parse";

export interface FnItem {
  /** Indice da linha em `lines` (a mesma entrada da funcao). */
  readonly line: number;
  readonly label: string | null;
  readonly insn: Arm64Insn | null;
}

export interface FnGraph {
  readonly items: readonly FnItem[];
  readonly succ: readonly (readonly number[])[];
  /** Mascara lida na saida da funcao (ret, desvio para fora, queda no fim da regiao); 0 nos demais itens. */
  readonly exitUses: readonly number[];
  readonly labelAt: ReadonlyMap<string, number>;
}

export type BuildResult =
  | { readonly ok: true; readonly graph: FnGraph }
  | { readonly ok: false; readonly reason: string };

/**
 * `implicitUses`: callee -> mascara de registradores (x9..x15) que ele le como ARGUMENTO IMPLICITO. Vazio no
 * programa de hoje (auditoria em `post/README.md`); o ponto de extensao existe para quando um helper asm nascer
 * lendo um temporario.
 */
/**
 * `movz x16, #N` (+ `movk x16, #M, lsl #16`) seguido de `sub|add sp, sp, x16` (frames > 4095 bytes, `emitSpAdjust`):
 * devolve o texto equivalente `sub|add sp, sp, #N` para a modelagem; qualquer outra linha volta igual.
 */
function spAdjustFromConstant(lines: readonly string[], index: number): string {
  const raw = lines[index] ?? "";
  const match = /^\s*(sub|add) sp, sp, (x1[67])\s*$/.exec(raw);
  if (match === null) return raw;
  const reg = match[2] ?? "";
  let value = 0;
  let found = false;
  for (let back = index - 1; back >= 0 && back >= index - 6; back -= 1) {
    const text = (lines[back] ?? "").trim();
    if (text === "") continue;
    const movk = new RegExp(`^movk ${reg}, #(\\d+), lsl #(\\d+)$`).exec(text);
    if (movk !== null) {
      value += Number(movk[1]) * 2 ** Number(movk[2]);
      continue;
    }
    const movz = new RegExp(`^movz ${reg}, #(\\d+)(?:, lsl #(\\d+))?$`).exec(text);
    if (movz !== null) {
      value += Number(movz[1]) * 2 ** Number(movz[2] ?? "0");
      found = true;
    }
    break;
  }
  return found ? `${match[1] ?? "sub"} sp, sp, #${value}` : raw;
}

export interface BuildOptions {
  readonly implicitUses?: ReadonlyMap<string, number>;
}

// O texto se repete muito (`str x9, [sp, #-16]!`, `movz x1, #34, lsl #0`): memoizar o parse corta ~3/4 do custo.
const parseCache = new Map<string, ParsedLine>();
function parseCached(text: string): ParsedLine {
  const hit = parseCache.get(text);
  if (hit !== undefined) return hit;
  const parsed = parseArm64Line(text);
  if (parseCache.size > 300_000) parseCache.clear();
  parseCache.set(text, parsed);
  return parsed;
}

export function buildFunction(lines: readonly string[], options: BuildOptions = {}): BuildResult {
  const items: FnItem[] = [];
  const labelAt = new Map<string, number>();
  for (let line = 0; line < lines.length; line += 1) {
    const parsed = parseCached(spAdjustFromConstant(lines, line));
    if (parsed.kind === "skip") continue;
    if (parsed.kind === "reject") return { ok: false, reason: parsed.reason };
    if (parsed.kind === "label") {
      if (labelAt.has(parsed.name)) return { ok: false, reason: "label-duplicate" };
      labelAt.set(parsed.name, items.length);
      items.push({ line, label: parsed.name, insn: null });
      continue;
    }
    const extra = parsed.insn.callee === null ? undefined : options.implicitUses?.get(parsed.insn.callee);
    items.push({ line, label: null, insn: extra === undefined ? parsed.insn : { ...parsed.insn, uses: parsed.insn.uses | extra } });
  }
  const succ: number[][] = [];
  const exitUses: number[] = [];
  for (let i = 0; i < items.length; i += 1) {
    const insn = items[i]?.insn ?? null;
    const next = i + 1 < items.length ? [i + 1] : [];
    let exit = 0;
    let out: number[] = next;
    if (insn === null) {
      if (next.length === 0) exit = RET_USES;
    } else if (insn.flow === "next" || insn.flow === "call") {
      if (next.length === 0) exit = RET_USES;
    } else if (insn.flow === "return") {
      out = [];
      exit = RET_USES;
    } else if (insn.flow === "trap") {
      out = [];
    } else {
      const targetIndex = insn.target === null ? undefined : labelAt.get(insn.target);
      if (insn.flow === "jump") {
        if (targetIndex === undefined) {
          out = [];
          exit = ALL_GP;
        } else out = [targetIndex];
      } else if (targetIndex === undefined) {
        // desvio condicional para fora da regiao: o destino pode ler qualquer registrador (conservador)
        exit = ALL_GP;
      } else out = [targetIndex, ...next];
    }
    succ.push(out);
    exitUses.push(exit);
  }
  return { ok: true, graph: { items, succ, exitUses, labelAt } };
}

export interface Liveness {
  readonly liveIn: Int32Array;
  readonly liveOut: Int32Array;
}

/** x9..x15: o que o emissor salva em volta de cada chamada. */
export const TMP_MASK = 0x7f << 9;

/**
 * `transparentSaves`: `bl` nao mata x9..x15 e o restore (`ldr xR,[sp],#16`) nao conta como escrita. Responde "R e lido
 * depois da chamada, atraves do save/restore?" (usado pela regra de GC).
 */
export function computeLiveness(graph: FnGraph, transparentSaves = false, skipUses?: ReadonlySet<number>, warm?: Liveness): Liveness {
  const count = graph.items.length;
  // `warm`: solucao anterior de um problema MENOR (menos usos) — a iteracao e monotona, entao partir dela converge em
  // 1-2 varreduras em vez de recomecar do zero.
  const liveIn = warm === undefined ? new Int32Array(count) : warm.liveIn.slice();
  const liveOut = warm === undefined ? new Int32Array(count) : warm.liveOut.slice();
  let changed = true;
  while (changed) {
    changed = false;
    for (let i = count - 1; i >= 0; i -= 1) {
      let out = graph.exitUses[i] ?? 0;
      for (const s of graph.succ[i] ?? []) out |= liveIn[s] ?? 0;
      const insn = graph.items[i]?.insn ?? null;
      const uses = insn === null || skipUses?.has(i) === true ? 0 : insn.uses;
      let defs = insn === null ? 0 : insn.defs;
      if (transparentSaves && insn !== null) {
        if (insn.flow === "call") defs &= ~TMP_MASK;
        else if (insn.stack.kind === "pop" && insn.stack.single !== null) defs = 0;
      }
      const inn = uses | (out & ~defs);
      if (out !== liveOut[i] || inn !== liveIn[i]) {
        liveOut[i] = out;
        liveIn[i] = inn;
        changed = true;
      }
    }
  }
  return { liveIn, liveOut };
}

/**
 * Separa um `.s` inteiro em funcoes: do rotulo global (`.globl X` + `X:`) ate a proxima. Dados (`.quad`, `.asciz`...)
 * e diretivas ficam FORA (devolvidos como `skipped`); so linhas de codigo entram em `lines`.
 */
export interface TextFunction {
  readonly name: string;
  readonly start: number;
  readonly lines: readonly string[];
}

export function splitTextFunctions(all: readonly string[]): TextFunction[] {
  const out: TextFunction[] = [];
  interface Acc { readonly name: string; readonly start: number; readonly lines: string[] }
  const state: { current: Acc | null } = { current: null };
  let inText = true;
  const flush = (): void => {
    if (state.current !== null) out.push(state.current);
    state.current = null;
  };
  for (let i = 0; i < all.length; i += 1) {
    const raw = all[i] ?? "";
    const line = raw.trim();
    if (line.startsWith(".section") || line === ".data" || line === ".bss" || line.startsWith(".const")) {
      flush();
      inText = line.includes("__text") || line.includes(".text");
      continue;
    }
    if (line === ".text") {
      flush();
      inText = true;
      continue;
    }
    if (!inText) continue;
    if (line.startsWith(".globl") || line.startsWith(".p2align") || line.startsWith(".align") || line.startsWith(".hidden")) {
      continue;
    }
    if (line.startsWith(".")) {
      // rotulo local `.L...:` fica no corpo; outra diretiva (dados) encerra a funcao
      if (line.endsWith(":") && !line.includes(" ")) {
        state.current?.lines.push(raw);
        continue;
      }
      flush();
      continue;
    }
    if (line.endsWith(":") && !line.includes(" ") && !line.startsWith("L") && !line.startsWith(".")) {
      flush();
      state.current = { name: line.slice(0, -1), start: i, lines: [raw] };
      continue;
    }
    state.current?.lines.push(raw);
  }
  flush();
  return out;
}
