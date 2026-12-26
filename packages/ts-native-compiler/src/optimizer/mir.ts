/**
 * MIR (middle IR) contracts used by the optimizer.
 *
 * Current scope focuses on loop optimization with explicit CFG + SSA values.
 */
import type {
  CountedForHint,
  CountedWhileHint,
  LoopCompareOp,
  NumericForKernelHint,
} from "./types.ts";

export type MIRValue = string;

export interface MIRPhi {
  kind: "phi";
  out: MIRValue;
  incomings: Array<{ block: string; value: MIRValue }>;
}

export type MIRInstruction =
  | { kind: "const"; out: MIRValue; value: number }
  | { kind: "param"; out: MIRValue; name: string }
  | { kind: "addImm"; out: MIRValue; input: MIRValue; value: number }
  | { kind: "cmp"; out: MIRValue; left: MIRValue; right: MIRValue; op: LoopCompareOp };

export type MIRTerminator =
  | { kind: "jump"; target: string }
  | { kind: "branch"; cond: MIRValue; thenTarget: string; elseTarget: string }
  | { kind: "return" };

export interface MIRBlock {
  id: string;
  phis: MIRPhi[];
  instructions: MIRInstruction[];
  terminator: MIRTerminator;
}

export interface MIRFunction {
  name: string;
  entry: string;
  blocks: MIRBlock[];
}

export interface MIRProgram {
  functions: MIRFunction[];
}

function inverseCmp(op: LoopCompareOp): LoopCompareOp {
  switch (op) {
    case "lt":
      return "ge";
    case "le":
      return "gt";
    case "gt":
      return "le";
    case "ge":
      return "lt";
  }
}

function buildCountedLoopShape(params: {
  name: string;
  initialInst: MIRInstruction;
  endValue: number;
  step: number;
  compare: LoopCompareOp;
}): MIRFunction {
  const entry = "entry";
  const header = "header";
  const body = "body";
  const exit = "exit";

  const iInit = "%i.init";
  const iCur = "%i.cur";
  const iNext = "%i.next";
  const end = "%end";
  const cond = "%cond";

  return {
    name: params.name,
    entry,
    blocks: [
      {
        id: entry,
        phis: [],
        instructions: [
          params.initialInst,
          { kind: "const", out: end, value: params.endValue },
        ],
        terminator: { kind: "jump", target: header },
      },
      {
        id: header,
        phis: [
          {
            kind: "phi",
            out: iCur,
            incomings: [
              { block: entry, value: iInit },
              { block: body, value: iNext },
            ],
          },
        ],
        instructions: [
          { kind: "cmp", out: cond, left: iCur, right: end, op: inverseCmp(params.compare) },
        ],
        terminator: { kind: "branch", cond, thenTarget: exit, elseTarget: body },
      },
      {
        id: body,
        phis: [],
        instructions: [{ kind: "addImm", out: iNext, input: iCur, value: params.step }],
        terminator: { kind: "jump", target: header },
      },
      {
        id: exit,
        phis: [],
        instructions: [],
        terminator: { kind: "return" },
      },
    ],
  };
}

export function buildCountedForMir(hint: CountedForHint | NumericForKernelHint): MIRFunction {
  return buildCountedLoopShape({
    name: `loop_${hint.id}`,
    initialInst: { kind: "const", out: "%i.init", value: hint.start },
    endValue: hint.end,
    step: hint.step,
    compare: hint.compare,
  });
}

export function buildCountedWhileMir(hint: CountedWhileHint): MIRFunction {
  return buildCountedLoopShape({
    name: `loop_${hint.id}`,
    initialInst: { kind: "param", out: "%i.init", name: hint.loopVar },
    endValue: hint.end,
    step: hint.step,
    compare: hint.compare,
  });
}
