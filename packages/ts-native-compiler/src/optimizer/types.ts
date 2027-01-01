/**
 * Optimizer public contracts.
 */
import type { IRNode, SourceLoc, TopLevelStmt } from "../ir/nodes.ts";
import type { Count } from "../progress.ts";

export type OptLevel = "O0" | "O1" | "O2";

export interface OptimizerLoc {
  file: string;
  line: number;
  column: number;
}

export type LoopCompareOp = "lt" | "le" | "gt" | "ge";

export interface CountedForHint {
  kind: "countedFor";
  id: string;
  loopVar: string;
  start: number;
  end: number;
  step: number;
  compare: LoopCompareOp;
  loc: OptimizerLoc | null;
}

export interface NumericForKernelHint {
  kind: "numericForKernel";
  id: string;
  loopVar: string;
  start: number;
  end: number;
  step: number;
  compare: LoopCompareOp;
  promotedVars: string[];
  loc: OptimizerLoc | null;
}

export interface CountedWhileHint {
  kind: "countedWhile";
  id: string;
  loopVar: string;
  end: number;
  step: number;
  compare: LoopCompareOp;
  loc: OptimizerLoc | null;
}

export type OptimizerHint = CountedForHint | CountedWhileHint | NumericForKernelHint;

export interface OptimizerOutput {
  statements: TopLevelStmt[];
  hints: Map<string, OptimizerHint>;
}

export interface OptimizeProgramParams {
  statements: TopLevelStmt[];
  optLevel: OptLevel;
  sourceFile: string;
  /** The value the declared type of a variable says it always has, where it does. */
  exactLiteralOf?: ExactLiteralOf;
  count?: Count;
}

export type ExactLiteral = number | boolean | string | null;

export type ExactLiteralOf = (node: IRNode) => ExactLiteral | undefined;

export function toOptimizerLoc(
  sourceFile: string,
  loc: SourceLoc | undefined,
): OptimizerLoc | null {
  if (!loc) return null;
  return {
    file: loc.file ?? sourceFile,
    line: loc.line,
    column: loc.column + 1,
  };
}
