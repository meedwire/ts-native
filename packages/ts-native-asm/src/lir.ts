/**
 * Minimal LIR + linear-scan allocation used by optimized loop paths.
 */

export type LirCompareOp = "eq" | "ne" | "lt" | "le" | "gt" | "ge";

export type LirInst =
  | { kind: "label"; name: string }
  | { kind: "const"; dst: string; value: number }
  | { kind: "addImm"; dst: string; src: string; value: number }
  | { kind: "branchCmp"; left: string; right: string; op: LirCompareOp; label: string }
  | { kind: "jump"; label: string };

export interface LirProgram {
  instructions: LirInst[];
}

export interface LirInterval {
  vreg: string;
  start: number;
  end: number;
}

function instUses(inst: LirInst): string[] {
  switch (inst.kind) {
    case "label":
    case "jump":
      return [];
    case "const":
      return [];
    case "addImm":
      return [inst.src];
    case "branchCmp":
      return [inst.left, inst.right];
  }
}

function instDef(inst: LirInst): string | null {
  if (inst.kind === "const" || inst.kind === "addImm") return inst.dst;
  return null;
}

function buildIntervals(program: LirProgram): LirInterval[] {
  const table = new Map<string, LirInterval>();
  for (let i = 0; i < program.instructions.length; i++) {
    const inst = program.instructions[i]!;
    const d = instDef(inst);
    if (d) {
      const prev = table.get(d);
      if (!prev) table.set(d, { vreg: d, start: i, end: i });
      else prev.end = i;
    }
    for (const u of instUses(inst)) {
      const prev = table.get(u);
      if (!prev) table.set(u, { vreg: u, start: i, end: i });
      else prev.end = i;
    }
  }
  return [...table.values()].sort((a, b) => a.start - b.start);
}

/**
 * Linear scan regalloc (no spill in this phase).
 */
export function allocateLinearScan(
  program: LirProgram,
  allocableRegs: readonly string[],
): Map<string, string> {
  const intervals = buildIntervals(program);
  const active: LirInterval[] = [];
  const mapping = new Map<string, string>();
  const free = [...allocableRegs];

  const expireOld = (pos: number) => {
    let i = 0;
    while (i < active.length) {
      if (active[i]!.end >= pos) {
        i++;
        continue;
      }
      const expired = active.splice(i, 1)[0]!;
      const reg = mapping.get(expired.vreg);
      if (reg) free.push(reg);
    }
  };

  for (const interval of intervals) {
    expireOld(interval.start);
    if (free.length === 0) {
      throw new Error(
        `[opt:regalloc] falta de registradores para ${interval.vreg} (allocable=${allocableRegs.length})`,
      );
    }
    const reg = free.pop()!;
    mapping.set(interval.vreg, reg);
    active.push(interval);
    active.sort((a, b) => a.end - b.end);
  }

  return mapping;
}

export function buildCountedLoopLir(params: {
  loopLabel: string;
  endLabel: string;
  start: number;
  end: number;
  step: number;
  exitCmpOp: LirCompareOp;
}): LirProgram {
  const counter = "v_counter";
  const limit = "v_limit";
  return {
    instructions: [
      { kind: "const", dst: counter, value: params.start },
      { kind: "const", dst: limit, value: params.end },
      { kind: "label", name: params.loopLabel },
      {
        kind: "branchCmp",
        left: counter,
        right: limit,
        op: params.exitCmpOp,
        label: params.endLabel,
      },
      { kind: "addImm", dst: counter, src: counter, value: params.step },
      { kind: "jump", label: params.loopLabel },
      { kind: "label", name: params.endLabel },
    ],
  };
}

