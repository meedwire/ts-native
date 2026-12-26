/**
 * save-elim: remove os pares `str xR,[sp,#-16]!` ... `ldr xR,[sp],#16` (R em x9..x15) cujo registrador esta MORTO
 * depois do restore. O emissor salva os 7 temporarios caller-saved em todo `bl`, vivos ou nao.
 *
 * Por que e seguro (cada condicao e verificada, senao o par fica):
 *  1. casamento por pilha ABSTRATA (lista de pushes, aloc/free de sp): o pop casa o push do topo; junto de dois
 *     caminhos com pilhas diferentes => a funcao inteira fica intacta;
 *  2. o restore escreve o MESMO registrador do push e R nao e lido depois dele (vivacidade em todos os caminhos);
 *  3. nenhum acesso `[sp,#imm]`/endereco de sp dentro do trecho alcanca o slot ou memoria abaixo dele (remover o
 *     push desloca sp em 16 e quebraria o deslocamento);
 *  4. GC (regra I2): R nao e base de um ponteiro derivado (`add xD, R, ...`) que continua vivo atraves de uma
 *     chamada do trecho — o GC e exato por objeto, um ponteiro interior nao o mantem;
 *  5. `free` de sp que descarta o slot sem pop bloqueia o par.
 */
import { gpBit, type StackEffect } from "./arm64-parse";
import { TMP_MASK, buildFunction, computeLiveness, type BuildOptions, type FnGraph, type Liveness } from "./cfg-liveness";

const IN_PLACE_DERIVE: ReadonlySet<string> = new Set(["add", "sub", "orr", "eor", "and"]);

/**
 * Dataflow para frente: por item e registrador, `derived` (bits 0..6) = de quais bases x9..x15 ele pode ser um ponteiro
 * DERIVADO/interior (`add|sub|orr|eor|and`), e `copyOf` (bits 8..14) = de quais bases ele e COPIA inteira (`mov`).
 * Uma copia retem o objeto sozinha; um derivado de uma copia (`mov x21,x9; add x22,x21,#8`) e derivado da base.
 */
function forwardDerived(graph: FnGraph): Uint16Array {
  const count = graph.items.length;
  const state = new Uint16Array(count * 31);
  const seen = new Uint8Array(count);
  const work: number[] = count > 0 ? [0] : [];
  seen[0] = 1;
  const out = new Uint16Array(31);
  const bitOf = (r: number): number => (r >= 9 && r <= 15 ? 1 << (r - 9) : 0);
  while (work.length > 0) {
    const i = work.pop();
    if (i === undefined) break;
    out.set(state.subarray(i * 31, i * 31 + 31));
    const insn = graph.items[i]?.insn ?? null;
    if (insn !== null) {
      if (insn.flow === "call") {
        for (let d = 0; d <= 17; d += 1) out[d] = 0;
      } else if (insn.derive !== null) {
        let from = 0;
        for (let s = 0; s < 31; s += 1) {
          if ((insn.derive.srcs & gpBit(s)) !== 0) {
            const v = out[s] ?? 0;
            from |= (v & 0x7f) | (v >> 8) | bitOf(s);
          }
        }
        for (let d = 0; d < 31; d += 1) if ((insn.derive.dst & gpBit(d)) !== 0) out[d] = from;
      } else if (insn.copy !== null) {
        const src = 31 - Math.clz32(insn.copy.src);
        const dst = 31 - Math.clz32(insn.copy.dst);
        const v = out[src] ?? 0;
        out[dst] = (v & 0x7f) | (v & 0x7f00) | (bitOf(src) << 8);
      } else if (IN_PLACE_DERIVE.has(insn.op) && (insn.uses & insn.defs) === insn.defs) {
        // `add x9, x9, #8`: continua derivado das mesmas bases
      } else {
        for (let d = 0; d < 31; d += 1) if ((insn.defs & gpBit(d)) !== 0) out[d] = 0;
      }
    }
    for (const s of graph.succ[i] ?? []) {
      let changed = seen[s] === 0;
      seen[s] = 1;
      for (let d = 0; d < 31; d += 1) {
        const merged = (state[s * 31 + d] ?? 0) | (out[d] ?? 0);
        if (merged !== state[s * 31 + d]) {
          state[s * 31 + d] = merged;
          changed = true;
        }
      }
      if (changed) work.push(s);
    }
  }
  return state;
}

export interface SaveElimPair {
  /** Indice do item do push. */
  readonly push: number;
  /** Itens dos pops (um por caminho). */
  readonly pops: readonly number[];
  readonly reg: number;
}

export interface SaveElimAnalysis {
  readonly ok: true;
  readonly graph: FnGraph;
  readonly liveOut: Int32Array;
  readonly removable: readonly SaveElimPair[];
  /** Pares candidatos (push de x9..x15 casado com pop do mesmo registrador) e por que cada um ficou. */
  readonly candidates: number;
  readonly blocked: ReadonlyMap<string, number>;
}

export type SaveElimResult = SaveElimAnalysis | { readonly ok: false; readonly reason: string };

interface Node {
  readonly id: number;
  readonly bytes: number;
  readonly parent: Node | null;
}

function sameStack(a: Node | null, b: Node | null): boolean {
  let x = a;
  let y = b;
  while (x !== y) {
    if (x === null || y === null) return false;
    if (x.id !== y.id || x.bytes !== y.bytes) return false;
    x = x.parent;
    y = y.parent;
  }
  return true;
}

interface PushInfo {
  readonly reg: number | null;
  readonly pops: number[];
  blocked: string | null;
}

export function analyzeSaveElim(lines: readonly string[], options: BuildOptions = {}): SaveElimResult {
  const built = buildFunction(lines, options);
  if (!built.ok) return built;
  const graph = built.graph;
  const count = graph.items.length;
  const pushes = new Map<number, PushInfo>();
  const states: (Node | null | undefined)[] = new Array<Node | null | undefined>(count).fill(undefined);
  let frameBase: Node | null | undefined;

  const fail = (reason: string): SaveElimResult => ({ ok: false, reason });
  const block = (id: number, why: string): void => {
    const info = pushes.get(id);
    if (info !== undefined && info.blocked === null) info.blocked = why;
  };

  const access = (state: Node | null, offset: number, size: number): void => {
    let extra = 0;
    for (let node = state; node !== null; node = node.parent) {
      if (extra >= offset + size) return;
      if (node.id >= 0) block(node.id, "sp-access");
      extra += node.bytes;
    }
  };

  const transfer = (index: number, state: Node | null): Node | null | "fail:pop" | "fail:free" | "fail:escape" | "fail:reset" => {
    const insn = graph.items[index]?.insn ?? null;
    if (insn === null) return state;
    const effect: StackEffect = insn.stack;
    switch (effect.kind) {
      case "none":
        return state;
      case "push":
        pushes.set(index, { reg: effect.single === null ? null : gpBit(effect.single), pops: [], blocked: null });
        return { id: index, bytes: 16, parent: state };
      case "pop": {
        if (state === null || state.id < 0) return "fail:pop";
        const info = pushes.get(state.id);
        if (info === undefined) return "fail:pop";
        info.pops.push(index);
        return state.parent;
      }
      case "alloc":
        return { id: -1, bytes: effect.bytes, parent: state };
      case "free": {
        let remaining = effect.bytes;
        let node = state;
        while (remaining > 0) {
          if (node === null) return "fail:free";
          if (node.bytes <= remaining) {
            if (node.id >= 0) block(node.id, "discarded-by-free");
            remaining -= node.bytes;
            node = node.parent;
          } else {
            if (node.id >= 0) return "fail:free";
            node = { id: -1, bytes: node.bytes - remaining, parent: node.parent };
            remaining = 0;
          }
        }
        return node;
      }
      case "access":
        access(state, effect.offset, effect.size);
        return state;
      case "address":
        if (effect.offset === null) return "fail:escape";
        access(state, effect.offset, 16);
        return state;
      case "frame":
        frameBase = state;
        return state;
      case "reset":
        if (frameBase === undefined) return "fail:reset";
        return frameBase;
    }
  };

  const stack: number[] = [0];
  states[0] = null;
  while (count > 0 && stack.length > 0) {
    const index = stack.pop();
    if (index === undefined) break;
    const state = states[index];
    if (state === undefined) continue;
    const next = transfer(index, state);
    if (typeof next === "string") return fail(next);
    for (const s of graph.succ[index] ?? []) {
      const seen = states[s];
      if (seen === undefined) {
        states[s] = next;
        stack.push(s);
      } else if (!sameStack(seen, next)) {
        return fail("stack-join-mismatch");
      }
    }
  }

  // Candidatos: push de x9..x15 casado so com pops do MESMO registrador e nao bloqueado pela pilha.
  const blocked = new Map<string, number>();
  const note = (why: string): void => {
    blocked.set(why, (blocked.get(why) ?? 0) + 1);
  };
  let candidates = 0;
  const assumed = new Set<number>();
  for (const [pushIndex, info] of pushes) {
    if (info.reg === null) continue;
    if (info.pops.length === 0) {
      note("no-pop");
      continue;
    }
    const reg = info.reg;
    if (info.pops.some((p) => {
      const insn = graph.items[p]?.insn ?? null;
      return insn === null || insn.stack.kind !== "pop" || insn.defs !== reg;
    })) continue;
    candidates += 1;
    if (info.blocked !== null) {
      note(info.blocked);
      continue;
    }
    assumed.add(pushIndex);
  }

  // Ponto fixo otimista: um push removido deixa de LER R, o que mata o par anterior da cadeia (o restore de um grupo
  // alimenta o push do grupo seguinte). Quem falha volta a ler R e a rodada seguinte reavalia.
  let derivedIn: Uint16Array | null = null;
  const anyDerive = graph.items.some((item) => item.insn?.derive != null && (item.insn.derive.srcs & TMP_MASK) !== 0);
  let liveOut: Int32Array = new Int32Array(0);
  let rounds = 0;
  let warmLive: Liveness | undefined;
  let warmAcross: Liveness | undefined;
  let failedLive = 0;
  let failedDerived = 0;
  while (assumed.size > 0) {
    rounds += 1;
    if (rounds > 96) return fail("save-elim-no-fixpoint");
    const live = computeLiveness(graph, false, assumed, warmLive);
    warmLive = live;
    liveOut = live.liveOut;
    let liveAcross: Int32Array | null = null;
    const drop: number[] = [];
    for (const pushIndex of assumed) {
      const info = pushes.get(pushIndex);
      if (info === undefined || info.reg === null) continue;
      const reg = info.reg;
      if (info.pops.some((p) => ((live.liveOut[p] ?? 0) & reg) !== 0)) {
        drop.push(pushIndex);
        failedLive += 1;
        continue;
      }
      // regra I2 (GC): um ponteiro derivado de R continua vivo atraves de uma chamada do trecho
      if (!anyDerive) continue;
      if (derivedIn === null) derivedIn = forwardDerived(graph);
      if (liveAcross === null) {
        warmAcross = computeLiveness(graph, true, assumed, warmAcross);
        liveAcross = warmAcross.liveOut;
      }
      const regBit = 1 << (31 - Math.clz32(reg) - 9);
      const derivedRows = derivedIn;
      const lastPop = Math.max(...info.pops);
      let hazard = false;
      for (let j = pushIndex + 1; j < lastPop && !hazard; j += 1) {
        const insn = graph.items[j]?.insn ?? null;
        if (insn === null || insn.flow !== "call") continue;
        const after = liveAcross[j] ?? 0;
        for (let d = 0; d < 31; d += 1) {
          if ((after & gpBit(d)) !== 0 && gpBit(d) !== reg && ((derivedRows[j * 31 + d] ?? 0) & 0x7f & regBit) !== 0) {
            hazard = true;
            break;
          }
        }
      }
      if (hazard) {
        drop.push(pushIndex);
        failedDerived += 1;
      }
    }
    if (drop.length === 0) break;
    for (const pushIndex of drop) assumed.delete(pushIndex);
  }
  if (failedLive > 0) blocked.set("live-after", failedLive);
  if (failedDerived > 0) blocked.set("derived-pointer-live", failedDerived);
  const removable: SaveElimPair[] = [];
  for (const pushIndex of assumed) {
    const info = pushes.get(pushIndex);
    if (info !== undefined && info.reg !== null) removable.push({ push: pushIndex, pops: info.pops, reg: info.reg });
  }
  return { ok: true, graph, liveOut, removable, candidates, blocked };
}

/** Valor de veneno: bit alto marcado, nunca um ponteiro valido nem um inteiro taggeado plausivel. */
export const POISON_INSTRUCTION = (reg: number): string => `movz x${31 - Math.clz32(reg)}, #0xdead, lsl #48`;

export function applySaveElim(
  lines: readonly string[],
  analysis: SaveElimAnalysis,
  poison: boolean,
): string[] {
  const drop = new Map<number, string | null>();
  for (const pair of analysis.removable) {
    const push = analysis.graph.items[pair.push];
    if (push !== undefined) drop.set(push.line, null);
    for (const pop of pair.pops) {
      const item = analysis.graph.items[pop];
      if (item !== undefined) drop.set(item.line, poison ? POISON_INSTRUCTION(pair.reg) : null);
    }
  }
  // O comprimento NAO muda: o builder nomeia rotulos por `lines.length`, e encolher repetiria nomes. Linha removida = "".
  const out: string[] = [];
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i] ?? "";
    if (!drop.has(i)) {
      out.push(line);
      continue;
    }
    out.push(drop.get(i) ?? "");
  }
  return out;
}
