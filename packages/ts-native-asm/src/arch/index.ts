/**
 * Architecture registry - add new architectures here.
 * 1. Create arch/<name>.ts implementing ArchBackend
 * 2. Import and register in ARCH_MAP
 */

import type { ArchBackend, AsmTarget } from "./types.ts";
import { createX86_64Backend, x86_64 } from "./x86_64.ts";
import { createArm64Backend, arm64 } from "./arm64.ts";
import { createArmv7Backend } from "./armv7.ts";

export const DEFAULT_ASM_TARGET: AsmTarget = {
  platform: "darwin",
  format: "macho",
  artifactMode: "executable",
};

export type Arch = "x86_64" | "arm64" | "armv7";

export function getBackend(arch: string, target: AsmTarget = DEFAULT_ASM_TARGET): ArchBackend {
  if ((target.platform === "ios" || target.platform === "ios-simulator") && arch !== "arm64") {
    throw new Error("iOS targets require the ARM64 backend");
  }
  if (target.platform === "windows" && arch !== "x86_64") {
    throw new Error("[asm:windows] only the x86_64 private ABI is implemented");
  }
  switch (arch) {
    case "x86_64":
      return createX86_64Backend(target);
    case "arm64":
      return createArm64Backend(target);
    case "armv7":
      return createArmv7Backend(target);
    default:
      throw new Error("Unknown architecture: " + arch + ". Available: x86_64, arm64, armv7");
  }
}

export { type ArchBackend } from "./types.ts";
export type { AsmTarget, AsmPlatform, AsmObjectFormat, ArtifactMode, OutputStream, F64LaneBackend, F64ArithOp, F64UnaryOp, F64CompareOp } from "./types.ts";
export { x86_64 } from "./x86_64.ts";
export { arm64 } from "./arm64.ts";
