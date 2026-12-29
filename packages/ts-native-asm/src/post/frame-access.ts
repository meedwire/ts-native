import { gpBit } from "./arm64-parse";
import { computeLiveness, type FnGraph } from "./cfg-liveness";
import type { SaveElimAnalysis } from "./save-elim";

const UNREACHED = -2;
const UNKNOWN = -1;

// Distance x29 - sp at entry to each instruction. The CFG still has the
// original line numbers. Removed saves and poisoned restores have no effect.
function frameDepths(lines: readonly string[], graph: FnGraph): Int32Array | undefined {
  const depths = new Int32Array(graph.items.length).fill(UNREACHED);
  depths[0] = UNKNOWN;
  const work = [0];
  while (work.length > 0) {
    const i = work.pop();
    if (i === undefined) break;
    const item = graph.items[i];
    if (item === undefined) return undefined;
    let depth = depths[i] ?? UNKNOWN;
    const insn = item.insn;
    if (insn !== null) {
      const effect = insn.stack;
      const line = lines[item.line]?.trim();
      if (line === undefined || line.includes("wsp")) return undefined;
      if (effect.kind === "frame") {
        if (line !== "mov x29, sp") return undefined;
        depth = 0;
      } else if ((insn.defs & gpBit(29)) !== 0) {
        depth = UNKNOWN;
      } else if (depth >= 0) {
        if (effect.kind === "reset") depth = 0;
        if (effect.kind === "push" && line.startsWith("st")) depth += 16;
        if (effect.kind === "pop" && line.startsWith("ld")) depth -= 16;
        if (effect.kind === "alloc" || effect.kind === "free") {
          // The parser normalizes register adjustments. Accept only the
          // builder's single movz form, never overlapping movk fragments.
          const reg = /, (x1[67])$/.exec(line);
          if (reg !== null && ![`movz ${reg[1]}, #${effect.bytes}`, `movz ${reg[1]}, #${effect.bytes}, lsl #0`].includes(lines[item.line - 1]?.trim() ?? "")) return undefined;
          depth += effect.kind === "alloc" ? effect.bytes : -effect.bytes;
        }
        if (depth > 0x7fffffff || depth % 16 !== 0) return undefined;
        if (depth < 0) depth = UNKNOWN;
      }
    }
    for (const next of graph.succ[i] ?? []) {
      if (depths[next] === UNREACHED) {
        depths[next] = depth;
        work.push(next);
      } else if (depths[next] !== depth) {
        return undefined;
      }
    }
  }
  return depths;
}

const ADDRESS = /^sub x16, x29, (?:#(\d+)|x(16|17))$/;
const ACCESS = /^(ldr|str) (x\d+), \[x16\]$/;
const CONSTANT = /^movz? x(16|17), #(\d+)(?:, lsl #0)?$/;

// The contiguous sequence has no alternate entry. Rewrite only if every
// temporary it defines is dead after the access, including on branch edges.
export function foldFrameAccesses(lines: string[], analysis: SaveElimAnalysis): string[] {
  if (!lines.some(line => line.includes("sub x16, x29,"))) return lines;
  const graph = analysis.graph;
  const depths = frameDepths(lines, graph);
  if (depths === undefined) return lines;
  const live = analysis.liveOut.length === graph.items.length ? analysis.liveOut : computeLiveness(graph).liveOut;
  let out = lines;
  for (let i = 0; i < graph.items.length; i += 1) {
    const item = graph.items[i];
    if (item?.insn?.op !== "sub") continue;
    const line = item.line;
    const address = ADDRESS.exec(lines[line]?.trim() ?? "");
    if (address === null || graph.items[i + 1]?.line !== line + 1) continue;
    const access = ACCESS.exec(lines[line + 1]?.trim() ?? "");
    if (access === null) continue;
    const depth = depths[i] ?? UNKNOWN;
    if (depth < 0) continue;
    let offset = Number(address[1]);
    let scratch = gpBit(16);
    if (address[2] !== undefined) {
      const constant = CONSTANT.exec(lines[line - 1]?.trim() ?? "");
      if (constant === null || constant[1] !== address[2]) continue;
      offset = Number(constant[2]);
      scratch |= gpBit(Number(address[2]));
    }
    const data = Number(access[2]?.slice(1));
    // A load into x16 writes the address over: nobody reads the old one.
    if (access[1] === "ldr" && data === 16) scratch &= ~gpBit(16);
    if (((live[i + 1] ?? -1) & scratch) !== 0 || (gpBit(data) & scratch) !== 0) continue;
    const displacement = depth - offset;
    if (offset <= 0 || displacement < 0 || displacement > 32760 || displacement % 8 !== 0) continue;
    if (out === lines) out = lines.slice();
    if (address[2] !== undefined) out[line - 1] = "";
    out[line] = "";
    out[line + 1] = `${access[1]} ${access[2]}, [sp, #${displacement}]`;
  }
  return out;
}
