/**
 * Deterministic pass manager descriptors by optimization level.
 */
import type { OptLevel } from "./types.ts";

export type OptimizerStage =
  | "canonicalize"
  | "const-prop"
  | "escape-analysis"
  | "presence-fold"
  | "redundant-presence-elim"
  | "typed-field-scalar"
  | "dce"
  | "cfg-simplify"
  | "counted-loop-detect"
  | "ssa-build"
  | "ssa-verify"
  | "licm"
  | "strength-reduction"
  | "induction-simplify"
  | "inline-restricted";

export function stagesForLevel(level: OptLevel): OptimizerStage[] {
  if (level === "O0") return [];
  if (level === "O1") {
    return ["canonicalize", "const-prop", "dce", "cfg-simplify"];
  }
  return [
    "canonicalize",
    "const-prop",
    "escape-analysis",
    "presence-fold",
    "redundant-presence-elim",
    "typed-field-scalar",
    "dce",
    "cfg-simplify",
    "counted-loop-detect",
    "ssa-build",
    "ssa-verify",
    "licm",
    "strength-reduction",
    "induction-simplify",
    "inline-restricted",
    "dce",
  ];
}
